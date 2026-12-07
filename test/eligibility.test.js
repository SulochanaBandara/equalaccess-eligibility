import assert from "node:assert/strict";
import test from "node:test";
import { evaluateEligibility, ruleSetDigest } from "../src/index.js";

const student = {
  grade_level: 9,
  citizenships: ["LK", "CA"],
  country_of_residence: "LK",
  date_of_birth: "2012-08-05",
  language_codes: ["en"],
  academic_score: null,
};
const context = { deadlineAt: "2026-08-05", programStartDate: "2027-08-05" };

function registration(student_attribute, allowed_operators, age_reference = null) {
  return { student_attribute, age_reference, allowed_operators, is_active: true };
}

const registry = new Map([
  ["grade", registration("student.grade_level", ["between", ">=", "<="])],
  ["citizenship", registration("student.citizenships", ["in", "not_in"])],
  ["residence", registration("student.country_of_residence", ["in", "=", "!="])],
  ["language", registration("constraints.language_codes", ["in"])],
  ["age_at_deadline", registration("derived.age", [">=", "<="], "at_deadline")],
  ["age_at_start", registration("derived.age", [">=", "<="], "at_program_start")],
  ["grade_confirmation", registration("student.grade_level", ["="])],
  ["score", { ...registration("scorecard.academic_score", [">="]), is_active: false }],
]);

function rule(rule_type, operator, values) {
  return {
    id: "test-" + rule_type,
    rule_type,
    operator,
    value_number: null,
    value_min: null,
    value_max: null,
    value_text: null,
    value_codes: null,
    value_boolean: null,
    value_date: null,
    ...values,
  };
}

const gradeRange = rule("grade", "between", { value_min: 7, value_max: 10 });
const residence = rule("residence", "in", { value_codes: ["LK"] });
const eligibility = (rules, attributes = student, dates = context) =>
  evaluateEligibility(rules, registry, attributes, dates);

test("reports an eligible result and identifies each passed rule", () => {
  const result = eligibility([gradeRange, residence]);
  assert.equal(result.outcome, "eligible");
  assert.deepEqual(result.passed_rules, [
    { rule_id: "test-grade", rule_type: "grade" },
    { rule_id: "test-residence", rule_type: "residence" },
  ]);
  assert.deepEqual(result.failed_rules, []);
  assert.deepEqual(result.missing_attributes, []);
  assert.match(result.rule_set_digest, /^[a-f0-9]{64}$/);
});

test("includes the expected and observed values when a rule fails", () => {
  const result = eligibility([gradeRange], { ...student, grade_level: 11 });
  assert.equal(result.outcome, "ineligible");
  assert.deepEqual(result.failed_rules, [{
    rule_id: "test-grade",
    rule_type: "grade",
    operator: "between",
    required: { min: 7, max: 10 },
    observed: 11,
  }]);
});

test("reports a missing attribute once even when multiple rules need it", () => {
  const result = eligibility(
    [gradeRange, rule("grade_confirmation", "=", { value_number: 9 })],
    { ...student, grade_level: null },
  );
  assert.equal(result.outcome, "indeterminate");
  assert.deepEqual(result.missing_attributes, ["student.grade_level"]);
});

test("a failed rule takes precedence over missing information", () => {
  const result = eligibility([gradeRange, residence], {
    ...student,
    grade_level: 11,
    country_of_residence: "",
  });
  assert.equal(result.outcome, "ineligible");
  assert.deepEqual(result.missing_attributes, ["student.country_of_residence"]);
});

test("comparisons include boundary values and support one-sided ranges", () => {
  for (const condition of [
    rule("grade", "between", { value_min: 7, value_max: 9 }),
    rule("grade", "between", { value_min: 9 }),
    rule("grade", ">=", { value_min: 9 }),
    rule("grade", "<=", { value_max: 9 }),
    rule("grade", "<=", { value_number: 9 }),
  ]) {
    assert.equal(eligibility([condition]).outcome, "eligible", condition.operator);
  }
  assert.equal(eligibility([rule("grade", ">=", { value_min: 10 })]).outcome, "ineligible");
});

test("checks membership against all reported citizenships", () => {
  assert.equal(eligibility([rule("citizenship", "in", { value_codes: ["SG", "CA"] })]).outcome, "eligible");
  assert.equal(eligibility([rule("citizenship", "not_in", { value_codes: ["CA"] })]).outcome, "ineligible");
  assert.equal(eligibility([rule("citizenship", "not_in", { value_codes: ["SG"] })]).outcome, "eligible");
  const result = eligibility([rule("citizenship", "in", { value_codes: ["LK"] })], {
    ...student,
    citizenships: [],
  });
  assert.equal(result.outcome, "indeterminate");
});

test("checks exact scalar equality and inequality", () => {
  const condition = rule("residence", "=", { value_text: "LK" });
  assert.equal(eligibility([condition]).outcome, "eligible");
  assert.equal(eligibility([{ ...condition, operator: "!=" }]).outcome, "ineligible");
  assert.equal(eligibility([{ ...condition, operator: "!=", value_text: "CA" }]).outcome, "eligible");
});

test("a known empty language list fails a required language check", () => {
  const condition = rule("language", "in", { value_codes: ["en"] });
  assert.equal(eligibility([condition]).outcome, "eligible");
  const result = eligibility([condition], { ...student, language_codes: [] });
  assert.equal(result.outcome, "ineligible");
  assert.deepEqual(result.failed_rules[0].observed, []);
});

test("age uses the UTC date and changes on the birthday", () => {
  const condition = rule("age_at_deadline", ">=", { value_min: 14 });
  for (const [deadlineAt, outcome] of [
    ["2026-08-04", "ineligible"],
    ["2026-08-05", "eligible"],
    ["2026-08-05T00:30:00+05:30", "ineligible"],
  ]) {
    assert.equal(eligibility([condition], student, { ...context, deadlineAt }).outcome, outcome);
  }
});

test("programme-start checks use the deadline when the start date is absent", () => {
  const condition = rule("age_at_start", ">=", { value_min: 15 });
  assert.equal(eligibility([condition]).outcome, "eligible");
  const fallback = eligibility([condition], student, { ...context, programStartDate: null });
  assert.equal(fallback.outcome, "ineligible");
  assert.equal(fallback.failed_rules[0].observed, 14);
});

test("an invalid calendar date, missing reference or future birth date needs clarification", () => {
  const condition = rule("age_at_deadline", "<=", { value_max: 18 });
  for (const [attributes, dates] of [
    [{ ...student, date_of_birth: "2012-02-30" }, context],
    [{ ...student, date_of_birth: "2027-01-01" }, context],
    [student, { ...context, deadlineAt: "2026-08-05T12:00" }],
    [student, { ...context, deadlineAt: null }],
  ]) {
    const result = eligibility([condition], attributes, dates);
    assert.equal(result.outcome, "indeterminate");
    assert.deepEqual(result.missing_attributes, ["derived.age"]);
  }
});

test("registered inactive rules are excluded from the decision", () => {
  const result = eligibility([rule("score", ">=", { value_number: 75 })]);
  assert.equal(result.outcome, "eligible");
  assert.deepEqual(result.passed_rules, []);
  assert.deepEqual(result.missing_attributes, []);
  assert.equal(eligibility([]).outcome, "eligible");
});

test("unknown rule types and unapproved operators raise configuration errors", () => {
  assert.throws(() => eligibility([rule("unknown", "=", { value_text: "x" })]), /missing from the registry/);
  assert.throws(() => eligibility([rule("grade", "=", { value_number: 9 })]), /operator is not allowed/);
});

test("contradictory, absent, or malformed policy values fail validation", () => {
  for (const condition of [
    rule("grade", "between", { value_min: 10, value_max: 7 }),
    rule("grade", "between", {}),
    rule("grade", ">=", { value_number: Infinity }),
    rule("grade", ">=", { value_number: 9, value_text: "9" }),
    rule("grade", "<=", { value_min: 7 }),
    rule("residence", "in", { value_codes: [] }),
    rule("residence", "in", { value_codes: [""] }),
  ]) {
    assert.throws(() => eligibility([condition]), TypeError);
  }
});

test("a policy uses each rule type at most once", () => {
  assert.throws(() => eligibility([gradeRange, { ...gradeRange, id: "another-grade" }]), /at most once/);
  assert.throws(() => ruleSetDigest([gradeRange, gradeRange]), /at most once/);
});

test("the digest ignores rule order, code order, and identifiers without mutating inputs", () => {
  const codes = Object.freeze(["SG", "LK"]);
  const countryRule = Object.freeze(rule("residence", "in", { value_codes: codes }));
  const rules = Object.freeze([gradeRange, countryRule]);
  const digest = ruleSetDigest(rules);
  assert.equal(digest, ruleSetDigest([
    { ...countryRule, id: "another-id", value_codes: ["LK", "SG"] },
    gradeRange,
  ]));
  assert.notEqual(digest, ruleSetDigest([gradeRange, { ...countryRule, value_codes: ["LK"] }]));
  assert.deepEqual(codes, ["SG", "LK"]);
  assert.deepEqual(rules, [gradeRange, countryRule]);
});

test("a misconfigured negative check cannot make an incompatible attribute eligible", () => {
  const badRegistry = new Map([
    ["wrong_scalar", registration("student.grade_level", ["!="])],
    ["wrong_membership", registration("student.grade_level", ["not_in"])],
  ]);
  assert.throws(() => evaluateEligibility(
    [rule("wrong_scalar", "!=", { value_text: "9" })], badRegistry, student, context,
  ), /scalar value does not match the bound attribute/);
  assert.throws(() => evaluateEligibility(
    [rule("wrong_membership", "not_in", { value_codes: ["9"] })], badRegistry, student, context,
  ), /membership requires a code or a list of codes/);
});
