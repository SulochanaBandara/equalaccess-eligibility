import { evaluateEligibility } from "../src/index.js";

const input = {
  value_number: null,
  value_min: null,
  value_max: null,
  value_text: null,
  value_codes: null,
  value_boolean: null,
  value_date: null,
};

const registry = new Map([
  ["grade_level", {
    student_attribute: "student.grade_level",
    age_reference: null,
    is_active: true,
    allowed_operators: ["between"],
  }],
  ["residence", {
    student_attribute: "student.country_of_residence",
    age_reference: null,
    is_active: true,
    allowed_operators: ["in"],
  }],
]);

const rules = [
  { ...input, id: "sample-grade", rule_type: "grade_level", operator: "between", value_min: 7, value_max: 10 },
  { ...input, id: "sample-residence", rule_type: "residence", operator: "in", value_codes: ["LK"] },
];

// Fictional opportunity and synthetic student attributes.
const student = {
  grade_level: 9,
  citizenships: [],
  country_of_residence: "LK",
  date_of_birth: null,
  language_codes: [],
  academic_score: null,
};
const context = { deadlineAt: null, programStartDate: null };

for (const [scenario, attributes] of [
  ["Grade 9, residence known", student],
  ["Grade 9, residence missing", { ...student, country_of_residence: "" }],
  ["Grade 11, residence known", { ...student, grade_level: 11 }],
]) {
  const result = evaluateEligibility(rules, registry, attributes, context);
  console.log(scenario + " → " + result.outcome);
  if (result.failed_rules.length) console.log("  Failed rules:", result.failed_rules);
  if (result.missing_attributes.length) console.log("  Missing attributes:", result.missing_attributes);
}
