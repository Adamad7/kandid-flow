/**
 * KandidFlow — API TypeScript Interfaces
 * Strictly mirrors backend Pydantic schemas (backend/app/schemas/) 1:1.
 * Strict typing: Zero `any` or untyped `Record<string, unknown>`.
 */

// ============================================================================
// Enums & Literal Types
// ============================================================================

export type SourcePortalType =
  | "justjoin"
  | "pracuj"
  | "nofluffjobs"
  | "linkedin"
  | "theprotocol"
  | "generic";

export type JobPortalType = SourcePortalType;

export type WorkModelType = "remote" | "hybrid" | "onsite";
export type SalaryPeriodType = "month" | "day" | "hour";

export type JobStatusType =
  | "inbox"
  | "parsing"
  | "failed_parsing"
  | "ready"
  | "applied"
  | "interview"
  | "rejected"
  | "offer"
  | "archived";

export type JobLanguageType = "pl" | "en";

export type CVLanguageType = JobLanguageType;

export type EventType = "interview" | "task_deadline" | "other";

export type TailoringModeType = "targeted_summary_keywords" | "full";

export type AutoParseModeType =
  | "auto_ollama_fallback_api"
  | "auto_ollama_only"
  | "auto_api_only"
  | "manual";

export type ApiProviderType = "gemini" | "openai" | "openrouter";

export type LLMProviderType =
  | "default"
  | "local"
  | "api"
  | "ollama"
  | "gemini"
  | "openai"
  | "openrouter";

// ============================================================================
// Inbox Schemas (Extension <-> Backend)
// ============================================================================

export interface ExtractorDiagnosticMetadata {
  page_title?: string | null;
  extracted_at?: string | null;
  extractor_version?: string | null;
  raw_selectors: string[];
  extra_info?: string | null;
}

export interface ExtractedJobPayload {
  source_url?: string | null;
  source_portal: SourcePortalType;
  source_name?: string | null;
  title?: string | null;
  company?: string | null;
  location_raw?: string | null;
  locations: string[];
  work_model?: WorkModelType | null;
  work_model_details?: string | null;
  salary_raw?: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  salary_period?: SalaryPeriodType | null;
  description_html?: string | null;
  description_text: string;
  requirements_raw: string[];
  tech_stack_raw?: string[];
  must_have_raw?: string[];
  nice_to_have_raw?: string[];
  benefits_raw?: string[];
  experience_level_raw?: string | null;
  contract_type_raw?: string | null;
  application_deadline?: string | null;
  notes?: string | null;
  rating: number;
  custom_metadata?: ExtractorDiagnosticMetadata | null;
}

export interface InboxCheckResponse {
  exists: boolean;
  job_id?: string | null;
  status?: string | null;
  role_title?: string | null;
  company_name?: string | null;
}

export interface InboxResponse {
  id: string; // UUID
  status: string;
  message: string;
  created_at: string; // ISO 8601
}

// ============================================================================
// Candidate Profile & Knowledge Base Schemas
// ============================================================================

export interface CandidateContactInfo {
  email?: string | null;
  phone?: string | null;
  location?: string | null;
  github?: string | null;
  linkedin?: string | null;
  portfolio?: string | null;
}

export interface SkillCategoryItem {
  category: string;
  skills: string[];
}

export interface ExperienceItem {
  position: string;
  company: string;
  location: string;
  start_date: string;
  end_date: string;
  highlights: string[];
}

export interface ProjectItem {
  name: string;
  role: string;
  url: string;
  start_date: string;
  end_date: string;
  description: string;
  technologies: string[];
  is_flagship?: boolean;
}

export interface EducationItem {
  institution: string;
  degree: string;
  field_of_study: string;
  start_date: string;
  end_date: string;
}

export interface CertificateItem {
  name: string;
  issuer: string;
  issue_date: string;
}

export interface LanguageItem {
  name: string;
  level: string;
}

export interface TrainingItem {
  name: string;
  organizer: string;
  date: string;
  description: string;
}

export interface AchievementItem {
  title: string;
  issuer: string;
  date: string;
  description: string;
}

export interface SummarySectionBlock {
  id: string;
  type: "summary";
  title: string;
  content: string;
}

export interface SkillsSectionBlock {
  id: string;
  type: "skills";
  title: string;
  items: SkillCategoryItem[];
}

export interface ExperienceSectionBlock {
  id: string;
  type: "experience";
  title: string;
  items: ExperienceItem[];
}

export interface ProjectsSectionBlock {
  id: string;
  type: "projects";
  title: string;
  items: ProjectItem[];
}

export interface EducationSectionBlock {
  id: string;
  type: "education";
  title: string;
  items: EducationItem[];
}

export interface CertificatesSectionBlock {
  id: string;
  type: "certificates";
  title: string;
  items: CertificateItem[];
}

export interface LanguagesSectionBlock {
  id: string;
  type: "languages";
  title: string;
  items: LanguageItem[];
}

export interface TrainingsSectionBlock {
  id: string;
  type: "trainings";
  title: string;
  items: TrainingItem[];
}

export interface AchievementsSectionBlock {
  id: string;
  type: "achievements";
  title: string;
  items: AchievementItem[];
}

export interface InterestsSectionBlock {
  id: string;
  type: "interests";
  title: string;
  items: string[];
}

export interface ClauseSectionBlock {
  id: string;
  type: "clause";
  title: string;
  content: string;
}

export interface CustomSectionBlock {
  id: string;
  type: "custom" | string;
  title: string;
  content?: string | null;
  items: string[];
}

export interface PageBreakSectionBlock {
  id: string;
  type: "pagebreak";
  title?: string;
}

export type CandidateSectionBlock =
  | SummarySectionBlock
  | SkillsSectionBlock
  | ExperienceSectionBlock
  | ProjectsSectionBlock
  | EducationSectionBlock
  | CertificatesSectionBlock
  | LanguagesSectionBlock
  | TrainingsSectionBlock
  | AchievementsSectionBlock
  | InterestsSectionBlock
  | ClauseSectionBlock
  | PageBreakSectionBlock
  | CustomSectionBlock;

export type SectionGenerationMode = "off" | "raw" | "ai";

export interface SectionDefaultConfig {
  id: string;
  mode: SectionGenerationMode;
}

export interface CandidateProfileBase {
  full_name: string;
  contact_info: CandidateContactInfo;
  sections: CandidateSectionBlock[];
  default_sections: SectionDefaultConfig[];
}

export interface CandidateProfileCreate extends CandidateProfileBase {}

export interface CandidateProfileUpdate {
  full_name?: string | null;
  contact_info?: CandidateContactInfo | null;
  sections?: CandidateSectionBlock[] | null;
  default_sections?: SectionDefaultConfig[] | null;
}

export interface CandidateProfileRead extends CandidateProfileBase {
  id: string; // UUID
  updated_at: string; // ISO 8601
}

export interface CandidateAIFillRequest {
  text: string;
  llm_provider?: LLMProviderType;
  llm_model?: string | null;
  api_key?: string | null;
  enable_thinking?: boolean | null;
  context_window?: number | null;
  mode?: "merge" | "replace";
  ai_model_id?: string | null;
}

export type CandidateAIFillFileOptions = Omit<CandidateAIFillRequest, "text">;

// ============================================================================
// Job Offer Schemas
// ============================================================================

export interface StructuredJobData {
  role_summary?: string | null;
  must_have: string[];
  nice_to_have: string[];
  tech_stack: string[];
  benefits: string[];
  experience_level?: string | null;
}

export interface JobOfferBase {
  source_url?: string | null;
  source_portal: JobPortalType;
  source_name?: string | null;
  company_name?: string | null;
  role_title?: string | null;
  status: JobStatusType;
  error_message?: string | null;
  language: JobLanguageType;
  work_model?: WorkModelType | null;
  work_model_details?: string | null;
  locations: string[];
  tags: string[];
  location_raw?: string | null;
  application_deadline?: string | null; // YYYY-MM-DD
  applied_at?: string | null; // ISO 8601
  next_interview_at?: string | null; // ISO 8601
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  salary_period?: SalaryPeriodType | null;
  contract_type?: string | null;
  rating: number;
  notes?: string | null;
}

export interface JobOfferCreate extends JobOfferBase {
  raw_payload: ExtractedJobPayload;
  structured_data?: StructuredJobData | null;
}

export interface JobOfferManualCreate {
  role_title?: string | null;
  company_name?: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  salary_period?: SalaryPeriodType | null;
  rating?: number;
  description_text?: string;
  source_url?: string | null;
  source_name?: string | null;
  notes?: string | null;
}

export interface JobOfferUpdate {
  source_url?: string | null;
  source_portal?: JobPortalType;
  source_name?: string | null;
  company_name?: string | null;
  role_title?: string | null;
  status?: JobStatusType;
  error_message?: string | null;
  language?: JobLanguageType;
  work_model?: WorkModelType | null;
  work_model_details?: string | null;
  locations?: string[];
  tags?: string[];
  location_raw?: string | null;
  application_deadline?: string | null;
  applied_at?: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  salary_period?: SalaryPeriodType | null;
  contract_type?: string | null;
  rating?: number;
  structured_data?: StructuredJobData | null;
  notes?: string | null;
}

export interface JobMatchEvidence {
  requirement: string;
  evidence: string;
  status: "matched" | "partial" | "missing";
}

export interface JobMatchReport {
  overall_score: number;
  positioning_summary: string;
  matched_keywords: string[];
  missing_requirements: string[];
  requirement_mappings: JobMatchEvidence[];
  recommendations: string[];
  generated_at?: string | null; // ISO 8601
}

export interface JobOfferSummaryRead extends JobOfferBase {
  id: string; // UUID
  structured_data?: StructuredJobData | null;
  match_report?: JobMatchReport | null;
  created_at: string; // ISO 8601
  updated_at: string; // ISO 8601
}

export interface JobOfferRead extends JobOfferSummaryRead {
  raw_payload: ExtractedJobPayload;
}

export interface JobBatchStatusUpdate {
  job_ids: string[];
  status: JobStatusType;
}

export interface JobBatchDelete {
  job_ids: string[];
}

export interface JobBatchResult {
  affected_count: number;
}

// ============================================================================
// Recruitment Event Schemas
// ============================================================================

export interface RecruitmentEventBase {
  job_offer_id: string; // UUID
  event_type: EventType;
  title: string;
  scheduled_at: string; // ISO 8601
  location_or_link?: string | null;
  interviewers?: string | null;
  notes?: string | null;
  is_completed: boolean;
}

export interface RecruitmentEventCreate extends RecruitmentEventBase {}

export interface RecruitmentEventUpdate {
  event_type?: EventType;
  title?: string;
  scheduled_at?: string;
  location_or_link?: string | null;
  interviewers?: string | null;
  notes?: string | null;
  is_completed?: boolean;
}

export interface RecruitmentEventRead extends RecruitmentEventBase {
  id: string; // UUID
  company_name?: string | null;
  role_title?: string | null;
  created_at: string; // ISO 8601
  updated_at: string; // ISO 8601
}

// ============================================================================
// CV Layout, Versions & Live Preview Schemas
// ============================================================================

export type FontWeight = "regular" | "medium" | "semibold" | "bold";

export type CVLinkDisplayMode = "url" | "label";

export interface CVElementStyle {
  font_family?: string | null;
  font_size_pt?: number | null;
  font_weight?: FontWeight | string | null;
}

export interface CVStyling {
  accent_color: string;
  document_font_family: string;
  link_display_mode?: CVLinkDisplayMode;
  full_name: CVElementStyle;
  job_title: CVElementStyle;
  contact_info: CVElementStyle;
  section_headings: CVElementStyle;
  section_text: CVElementStyle;
  clause: CVElementStyle;
  heading_line_height_em: number;
  section_text_line_height_em: number;
  margin_x_cm: number;
  margin_y_cm: number;
  section_spacing_em: number;
}

export interface CVLayoutSchema {
  full_name?: string | null;
  job_title?: string | null;
  contact_info?: CandidateContactInfo | null;
  language: CVLanguageType;
  sections: CandidateSectionBlock[];
  styling?: CVStyling;
}

export interface CVPreviewRequest {
  sections: string[];
  job_offer_id?: string | null; // UUID
  language: CVLanguageType;
  custom_instructions?: string | null;
  layout_schema?: CVLayoutSchema | null;
  section_only?: boolean;
}

export interface CVPreviewResponse {
  svg_pages: string[];
  svg_content: string;
  version_id?: string | null; // UUID
}

export interface CVSectionConfig {
  id: string;
  mode: SectionGenerationMode;
}

export type CVSectionFallbackReason =
  | "llm_error"
  | "missing_from_llm"
  | "empty_or_invalid_output"
  | "validation_error";

export interface CVSectionFallbackWarning {
  section_id: string;
  section_title: string;
  reason: CVSectionFallbackReason;
  message: string;
}

export interface CVGenerateRequest {
  job_offer_id: string; // UUID
  sections?: CVSectionConfig[];
  preset_id?: string | null; // UUID
  tailoring_mode?: TailoringModeType;
  language?: CVLanguageType;
  target_pages?: 1 | 2 | null;
  custom_instructions?: string | null;
  llm_provider?: LLMProviderType;
  llm_model?: string | null;
  api_key?: string | null;
  enable_thinking?: boolean | null;
  ai_model_id?: string | null;
}

export interface CVVersionBase {
  job_offer_id: string; // UUID
  parent_preset_id?: string | null; // UUID
  version_number: number;
  title?: string | null;
  is_active: boolean;
  language: CVLanguageType;
  layout_schema: CVLayoutSchema;
  change_summary?: string | null;
}

export interface CVVersionCreate extends CVVersionBase {}

export interface CVVersionUpdate {
  parent_preset_id?: string | null;
  title?: string | null;
  is_active?: boolean;
  layout_schema?: CVLayoutSchema | null;
  change_summary?: string | null;
}

export interface CVVersionRead extends CVVersionBase {
  id: string; // UUID
  generation_warnings?: CVSectionFallbackWarning[];
  created_at: string; // ISO 8601
}

export interface CVVersionWithJobRead extends CVVersionRead {
  job_role_title?: string | null;
  job_company_name?: string | null;
  job_status?: string | null;
}

export interface CVVersionDuplicateRequest {
  title?: string | null;
  target_job_offer_id?: string | null; // UUID
}

export interface CVRefineTurn {
  instruction: string;
  change_summary: string;
}

export interface CVRefineBlockRequest {
  block_id: string;
  instruction: string;
  current_block?: CandidateSectionBlock | null;
  preview_only?: boolean;
  item_index?: number | null;
  conversation_history?: CVRefineTurn[];
  llm_provider?: LLMProviderType;
  llm_model?: string | null;
  enable_thinking?: boolean | null;
  ai_model_id?: string | null;
}

export interface CVRefineBlockResponse {
  block_id: string;
  refined_block: CandidateSectionBlock;
  change_explanation?: string | null;
  applied: boolean;
  version?: CVVersionRead | null;
}

export interface CVVisualAuditRequest {
  layout_schema?: CVLayoutSchema | null;
  llm_provider?: LLMProviderType;
  llm_model?: string | null;
  enable_thinking?: boolean | null;
  ai_model_id?: string | null;
}

export interface CVVisualAuditIssue {
  severity: "high" | "medium" | "low";
  category: "layout" | "content" | "ats" | "clarity";
  section_id?: string | null;
  title: string;
  description: string;
  suggested_instruction?: string | null;
}

export interface CVVisualAuditResponse {
  overall_verdict: string;
  visual_score: number;
  page_count: number;
  used_multimodal_pdf: boolean;
  strengths: string[];
  issues: CVVisualAuditIssue[];
}

// ============================================================================
// Base CV Presets / Archetypes Schemas
// ============================================================================

export interface BaseCVPresetBase {
  title: string;
  language: CVLanguageType;
  layout_schema: CVLayoutSchema;
}

export interface BaseCVPresetCreate extends BaseCVPresetBase {}

export interface BaseCVPresetUpdate {
  title?: string | null;
  language?: CVLanguageType | null;
  layout_schema?: CVLayoutSchema | null;
}

export interface BaseCVPresetRead extends BaseCVPresetBase {
  id: string; // UUID
  created_at: string; // ISO 8601
  updated_at: string; // ISO 8601
}

// ============================================================================
// Application Settings Schemas
// ============================================================================

export type ReasoningEffortType = "low" | "medium" | "high";
export type RoutingModeType = "fallback" | "local" | "cloud";
export type AITaskType =
  | "job_parsing"
  | "job_matching"
  | "cv_generation"
  | "cv_refinement"
  | "knowledge_base_parsing";
export type AIModelKindType = "local" | "cloud";
export type AIModelProviderType = "ollama" | "gemini" | "openai" | "openrouter";

export interface AIModelRead {
  id: string;
  name: string;
  kind: AIModelKindType;
  provider: AIModelProviderType;
  model_id: string;
  base_url?: string | null;
  context_window: number;
  enable_thinking: boolean;
  reasoning_effort: ReasoningEffortType;
  thinking_budget?: number | null;
  is_verified: boolean;
  verification_message?: string | null;
  verified_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AIModelCreate {
  name?: string | null;
  kind: AIModelKindType;
  provider: AIModelProviderType;
  model_id: string;
  base_url?: string | null;
  context_window?: number;
  enable_thinking?: boolean;
  reasoning_effort?: ReasoningEffortType;
  thinking_budget?: number | null;
  is_verified?: boolean;
  verification_message?: string | null;
}

export interface AIModelUpdate {
  name?: string | null;
  kind?: AIModelKindType | null;
  provider?: AIModelProviderType | null;
  model_id?: string | null;
  base_url?: string | null;
  context_window?: number | null;
  enable_thinking?: boolean | null;
  reasoning_effort?: ReasoningEffortType | null;
  thinking_budget?: number | null;
  is_verified?: boolean | null;
  verification_message?: string | null;
}

export interface AIModelTestRequest {
  kind: AIModelKindType;
  provider: AIModelProviderType;
  model_id: string;
  base_url?: string | null;
  context_window?: number | null;
  enable_thinking?: boolean;
  reasoning_effort?: ReasoningEffortType | null;
  thinking_budget?: number | null;
}

export interface LocalModelConfig {
  model: string;
  context_window: number;
  enable_thinking: boolean;
  reasoning_effort: ReasoningEffortType;
  thinking_budget?: number | null;
}

export interface CloudModelConfig {
  provider: ApiProviderType;
  model: string;
  context_window: number;
  enable_thinking: boolean;
  reasoning_effort: ReasoningEffortType;
  thinking_budget?: number | null;
}

export interface TaskModelConfig {
  primary_model_id?: string | null;
  fallback_model_id?: string | null;
  routing_mode: RoutingModeType;
  local_model: LocalModelConfig;
  cloud_model: CloudModelConfig;
  local_test_passed: boolean;
  local_test_message?: string | null;
  cloud_test_passed: boolean;
  cloud_test_message?: string | null;
  system_prompt?: string | null;
}

export interface AITasksConfig {
  job_parsing: TaskModelConfig;
  job_matching: TaskModelConfig;
  cv_generation: TaskModelConfig;
  cv_refinement: TaskModelConfig;
  knowledge_base_parsing: TaskModelConfig;
}

export interface AppSettingsBase {
  auto_parse_mode: AutoParseModeType;
  ollama_base_url: string;
  ollama_model: string;
  api_provider: ApiProviderType;
  api_model: string;
  tasks_config: AITasksConfig;
}

export interface AppSettingsUpdate {
  auto_parse_mode?: AutoParseModeType | null;
  ollama_base_url?: string | null;
  ollama_model?: string | null;
  api_provider?: ApiProviderType | null;
  api_model?: string | null;
  tasks_config?: AITasksConfig | null;
}

export interface AppSettingsRead extends AppSettingsBase {
  id: number;
  updated_at: string; // ISO 8601
  has_gemini_api_key: boolean;
  has_openai_api_key: boolean;
  has_openrouter_api_key: boolean;
  default_cv_generation_system_prompt: string;
  models: AIModelRead[];
}

export interface OllamaTestRequest {
  ollama_base_url?: string | null;
  ollama_model?: string | null;
  context_window?: number | null;
  enable_thinking?: boolean;
  reasoning_effort?: ReasoningEffortType | null;
  thinking_budget?: number | null;
  task?: AITaskType | null;
}

export interface CloudTestRequest {
  provider: ApiProviderType;
  model?: string | null;
  context_window?: number | null;
  enable_thinking?: boolean;
  reasoning_effort?: ReasoningEffortType | null;
  thinking_budget?: number | null;
  task?: AITaskType | null;
}

export interface SettingsConnectionTestResponse {
  success: boolean;
  message: string;
  available_models: string[] | null;
  latency_ms: number | null;
}

export interface AIModelTestResponse extends SettingsConnectionTestResponse {
  model?: AIModelRead | null;
}

export interface OllamaModelItem {
  name: string;
  size_bytes?: number | null;
  parameter_size?: string | null;
  quantization_level?: string | null;
  modified_at?: string | null;
}

export interface OllamaModelsResponse {
  success: boolean;
  models: OllamaModelItem[];
  message: string;
}

// ============================================================================
// Realtime Server-Sent Events (SSE) Schemas
// ============================================================================

export type RealtimeEventType =
  | "job_created"
  | "job_updated"
  | "job_deleted"
  | "jobs_batch_updated"
  | "jobs_batch_deleted"
  | "ping";

export interface RealtimeEventPayload {
  job_id?: string | null;
  job_ids?: string[] | null;
  role_title?: string | null;
  company_name?: string | null;
  status?: string | null;
  message?: string | null;
}

export interface RealtimeEvent {
  event: RealtimeEventType;
  payload: RealtimeEventPayload;
  timestamp: string;
}

// ============================================================================
// Attachment Schemas
// ============================================================================

export type JobAttachmentCategory =
  | "cv_external"
  | "cover_letter"
  | "recruitment_task"
  | "offer_letter"
  | "other";

export interface JobAttachmentRead {
  id: string; // UUID
  job_offer_id: string; // UUID
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  category: JobAttachmentCategory;
  notes?: string | null;
  created_at: string; // ISO 8601
  download_url: string;
}

export interface JobAttachmentUpdate {
  category?: JobAttachmentCategory;
  notes?: string | null;
}

// ============================================================================
// Analytics & Funnel Schemas
// ============================================================================

export interface RecruitmentFunnelStage {
  stage: string;
  label: string;
  count: number;
  percentage: number;
}

export interface PortalPerformanceMetric {
  portal: string;
  label: string;
  total_offers: number;
  applied_count: number;
  interview_count: number;
  offer_count: number;
  response_rate: number;
}

export interface WorkModelMetric {
  work_model: string;
  label: string;
  count: number;
  percentage: number;
}

export interface StaleApplicationAlert {
  job_id: string;
  role_title: string;
  company_name: string;
  applied_at: string;
  days_waiting: number;
  is_ghosting_risk: boolean;
}

export interface AnalyticsOverviewResponse {
  total_offers: number;
  inbox_count: number;
  ready_count: number;
  applied_count: number;
  interview_count: number;
  offer_count: number;
  rejected_count: number;
  archived_count: number;
  overall_response_rate: number;
  average_response_days: number | null;
  ghosting_alert_count: number;
  funnel: RecruitmentFunnelStage[];
  portals: PortalPerformanceMetric[];
  work_models: WorkModelMetric[];
  stale_applications: StaleApplicationAlert[];
}

// ============================================================================
// AI Follow-up Generation Schemas
// ============================================================================

export type FollowUpTone = "polite_inquiry" | "enthusiastic" | "short_checkin";
export type FollowUpPlatform = "email" | "linkedin";

export interface FollowUpGenerateRequest {
  tone: FollowUpTone;
  platform: FollowUpPlatform;
  custom_notes?: string | null;
}

export interface FollowUpGenerateResponse {
  subject?: string | null;
  content: string;
  generated_at: string; // ISO 8601
}
