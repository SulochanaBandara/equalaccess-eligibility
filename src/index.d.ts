export type RuleOperator = ">=" | "<=" | "between" | "=" | "!=" | "in" | "not_in";
export type EvaluationOutcome = "eligible" | "ineligible" | "indeterminate";
export type AgeReference = "at_deadline" | "at_program_start";
export type StudentAttribute =
  | "student.grade_level"
  | "student.citizenships"
  | "student.country_of_residence"
  | "constraints.language_codes"
  | "derived.age"
  | "scorecard.academic_score";

export interface StudentAttributes {
  grade_level: number | null;
  citizenships: readonly string[];
  country_of_residence: string;
  date_of_birth: string | null;
  language_codes: readonly string[];
  academic_score: number | null;
}

export interface EvaluationContext {
  deadlineAt: string | null;
  programStartDate: string | null;
}

export interface RuleTypeRow {
  student_attribute: StudentAttribute;
  age_reference: AgeReference | null;
  is_active: boolean;
  allowed_operators: readonly RuleOperator[];
}

export interface EligibilityRuleRow {
  id: string;
  rule_type: string;
  operator: RuleOperator;
  value_number: number | null;
  value_min: number | null;
  value_max: number | null;
  value_text: string | null;
  value_codes: readonly string[] | null;
  value_boolean: boolean | null;
  value_date: string | null;
}

export interface RuleReference {
  rule_id: string;
  rule_type: string;
}

export interface FailedRule extends RuleReference {
  operator: RuleOperator;
  required: unknown;
  observed: unknown;
}

export interface EvaluationResult {
  outcome: EvaluationOutcome;
  passed_rules: RuleReference[];
  failed_rules: FailedRule[];
  missing_attributes: string[];
  rule_set_digest: string;
}

export function evaluateEligibility(
  rules: readonly EligibilityRuleRow[],
  registry: ReadonlyMap<string, RuleTypeRow>,
  attributes: StudentAttributes,
  context: EvaluationContext,
): EvaluationResult;

export function ruleSetDigest(rules: readonly EligibilityRuleRow[]): string;
