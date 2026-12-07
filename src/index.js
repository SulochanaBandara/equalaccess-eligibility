import { createHash } from "node:crypto";

/** Whole years between the birth date and the reference date in UTC. */
function ageAt(dob, reference) {
  let age = reference.getUTCFullYear() - dob.getUTCFullYear();
  const anniversaryPassed =
    reference.getUTCMonth() > dob.getUTCMonth() ||
    (reference.getUTCMonth() === dob.getUTCMonth() && reference.getUTCDate() >= dob.getUTCDate());
  if (!anniversaryPassed) age -= 1;
  return age;
}

/** Parse a calendar date or a timestamp with an explicit UTC offset. */
function parseDate(value) {
  const explicitISODate = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/;
  if (value === null || !explicitISODate.test(value)) return null;
  const calendarDay = value.slice(0, 10);
  const midnight = new Date(calendarDay + "T00:00:00Z");
  const instant = new Date(value);
  if (Number.isNaN(midnight.getTime()) || Number.isNaN(instant.getTime())) return null;
  return midnight.toISOString().slice(0, 10) === calendarDay ? instant : null;
}

/** Resolve an attribute for a rule. */
function resolveAttribute(path, ageReference, attributes, context) {
  switch (path) {
    case "student.grade_level":
      return { value: attributes.grade_level, missing: attributes.grade_level === null };
    case "student.citizenships":
      return { value: attributes.citizenships, missing: attributes.citizenships.length === 0 };
    case "student.country_of_residence":
      return { value: attributes.country_of_residence, missing: !attributes.country_of_residence };
    case "constraints.language_codes":
      // An empty derived set is data, not absence: language rules fail rather
      // than stall when the student recorded no qualifying proficiency.
      return { value: attributes.language_codes, missing: false };
    case "derived.age": {
      const birthDate = parseDate(attributes.date_of_birth);
      const reference = parseDate(
        ageReference === "at_program_start" && context.programStartDate !== null
          ? context.programStartDate
          : context.deadlineAt,
      );
      if (birthDate === null || reference === null || birthDate > reference) {
        return { value: null, missing: true };
      }
      return { value: ageAt(birthDate, reference), missing: false };
    }
    case "scorecard.academic_score":
      return { value: attributes.academic_score, missing: attributes.academic_score === null };
    default:
      return { value: null, missing: true };
  }
}

function invalidRule(rule, reason) {
  throw new TypeError("Invalid eligibility rule " + rule.rule_type + ": " + reason);
}

/** Enforce value constraints normally provided by the platform database. */
function validateRuleValues(rule) {
  const { value_number, value_min, value_max, value_text, value_codes, value_boolean, value_date } = rule;
  const hasRange = value_min !== null || value_max !== null;
  const groups = [value_number !== null, hasRange, value_text !== null, value_codes !== null,
    value_boolean !== null, value_date !== null];
  if (groups.filter(Boolean).length !== 1) invalidRule(rule, "provide exactly one value group");
  if (![value_number, value_min, value_max].every((value) => value === null || Number.isFinite(value))) {
    invalidRule(rule, "numeric values must be finite");
  }

  switch (rule.operator) {
    case ">=":
      if (value_number !== null || (value_min !== null && value_max === null)) return;
      break;
    case "<=":
      if (value_number !== null || (value_max !== null && value_min === null)) return;
      break;
    case "between":
      if (hasRange && (value_min === null || value_max === null || value_min <= value_max)) return;
      break;
    case "=":
    case "!=":
      if (value_number !== null || typeof value_text === "string" || typeof value_boolean === "boolean"
        || (typeof value_date === "string" && value_date.length === 10 && parseDate(value_date) !== null)) return;
      break;
    case "in":
    case "not_in":
      if (Array.isArray(value_codes) && value_codes.length > 0
        && value_codes.every((code) => typeof code === "string" && code.length > 0)) return;
      break;
  }
  invalidRule(rule, "value does not match the operator");
}

/** Returns the decision and the expected value for the explanation. */
function applyRule(rule, observed) {
  switch (rule.operator) {
    case ">=": {
      const bound = rule.value_number ?? rule.value_min;
      return { pass: typeof observed === "number" && bound !== null && observed >= bound, required: bound };
    }
    case "<=": {
      const bound = rule.value_number ?? rule.value_max;
      return { pass: typeof observed === "number" && bound !== null && observed <= bound, required: bound };
    }
    case "between": {
      const pass =
        typeof observed === "number" &&
        (rule.value_min === null || observed >= rule.value_min) &&
        (rule.value_max === null || observed <= rule.value_max);
      return { pass, required: { min: rule.value_min, max: rule.value_max } };
    }
    case "=":
    case "!=": {
      const required = rule.value_boolean ?? rule.value_text ?? rule.value_number ?? rule.value_date;
      if (Array.isArray(observed) || typeof observed !== typeof required) {
        invalidRule(rule, "scalar value does not match the bound attribute");
      }
      const equal = observed === required;
      return { pass: rule.operator === "=" ? equal : !equal, required };
    }
    case "in":
    case "not_in": {
      const observedSet = Array.isArray(observed) ? observed : [observed];
      if (!observedSet.every((code) => typeof code === "string")) {
        invalidRule(rule, "membership requires a code or a list of codes");
      }
      const codes = rule.value_codes;
      const overlap = observedSet.some((code) => codes.includes(code));
      return { pass: rule.operator === "in" ? overlap : !overlap, required: codes };
    }
  }
}

/** SHA-256 of canonical rule conditions, with rule IDs excluded. */
export function ruleSetDigest(rules) {
  if (new Set(rules.map((rule) => rule.rule_type)).size !== rules.length) {
    throw new TypeError("Use each rule type at most once per opportunity");
  }
  const canonical = [...rules]
    .sort((a, b) => a.rule_type.localeCompare(b.rule_type))
    .map((rule) => [
      rule.rule_type,
      rule.operator,
      rule.value_number,
      rule.value_min,
      rule.value_max,
      rule.value_text,
      rule.value_codes === null ? null : [...rule.value_codes].sort(),
      rule.value_boolean,
      rule.value_date,
    ]);
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

/** Evaluate rule conditions for one opportunity. */
export function evaluateEligibility(rules, registry, attributes, context) {
  const passed = [];
  const failed = [];
  const missing = [];

  for (const rule of rules) {
    const ruleType = registry.get(rule.rule_type);
    if (ruleType === undefined) invalidRule(rule, "rule type is missing from the registry");
    if (ruleType.is_active === false) continue;
    if (ruleType.is_active !== true || !ruleType.allowed_operators.includes(rule.operator)) {
      invalidRule(rule, "operator is not allowed by the registry");
    }
    if (ruleType.student_attribute === "derived.age" && ruleType.age_reference !== "at_deadline"
      && ruleType.age_reference !== "at_program_start") invalidRule(rule, "choose an age reference");
    validateRuleValues(rule);

    const { value, missing: isMissing } = resolveAttribute(
      ruleType.student_attribute,
      ruleType.age_reference,
      attributes,
      context,
    );
    if (isMissing) {
      if (!missing.includes(ruleType.student_attribute)) missing.push(ruleType.student_attribute);
      continue; // missing attribute ⇒ this rule is indeterminate
    }

    const { pass, required } = applyRule(rule, value);
    if (pass) {
      passed.push({ rule_id: rule.id, rule_type: rule.rule_type });
    } else {
      failed.push({
        rule_id: rule.id,
        rule_type: rule.rule_type,
        operator: rule.operator,
        required,
        observed: value,
      });
    }
  }

  const outcome =
    failed.length > 0 ? "ineligible" : missing.length > 0 ? "indeterminate" : "eligible";

  return {
    outcome,
    passed_rules: passed,
    failed_rules: failed,
    missing_attributes: missing,
    rule_set_digest: ruleSetDigest(rules),
  };
}
