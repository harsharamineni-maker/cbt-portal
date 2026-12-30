import type { Timestamp } from 'firebase/firestore';

export type Subject =
  | 'Mathematics'
  | 'Physics'
  | 'Chemistry'
  | 'Biology'
  | 'Botany'
  | 'Zoology'
  | 'General'
  | string;

export type QuestionType = 'MCQ' | 'NUMERICAL';

export type OptionId = 'A' | 'B' | 'C' | 'D';

/** Normalized bounding box from Gemini: 1-based page, [ymin, xmin, ymax, xmax] in 0..1000 */
export interface DiagramBox {
  page: number;
  box_2d: [number, number, number, number];
}

export type QuestionStatus =
  | 'not_visited'
  | 'unanswered'
  | 'answered'
  | 'review'
  | 'answered_and_review';

export interface Option {
  id: OptionId | string;
  text: string;
  isLatex?: boolean;
}

export interface Segment {
  type: 'text' | 'math';
  content: string;
}

export interface Question {
  id: string;
  subject: Subject;
  questionType?: QuestionType; // Defaults to 'MCQ' for backward compatibility
  section?: string; // e.g., 'Section A', 'Section B'
  questionNumber: number;
  questionText: string;
  isLatex?: boolean;
  hasImage?: boolean;
  imageDescription?: string | null;
  segments?: Segment[] | null;
  imageUrl: string | null;
  diagramBox?: DiagramBox | null;
  optionImages?: Partial<Record<OptionId, string>>;
  optionDiagramBoxes?: Partial<Record<OptionId, DiagramBox>>;
  options: Option[] | null;
  correctOption: OptionId | null;
  correctAnswer?: string | null; // For NUMERICAL questions (e.g., "15", "2.5", "-4")
  answerTolerance?: number; // Default 0.01 for decimals, 0 for integers
  needsAnswerKey: boolean;
  topic: string;
}

export interface TestState {
  currentSubject: Subject;
  currentQuestionIndex: number;
  userAnswers: Record<string, string>;
  questionStatus: Record<string, QuestionStatus>;
  timeRemaining: number;
  isSubmitted: boolean;
}

// ── Phase 2/3/4 Shared Domain Types ─────────────────────────────────────────

export type ExamPreset = 'JEE_MAIN' | 'EAPCET' | 'NEET' | 'CUSTOM';

export type TestStatus = 'draft' | 'published' | 'closed';

export type ScheduleMode = 'flexible' | 'scheduled';

export interface MarkingScheme {
  correct: number;
  wrong: number; // positive magnitude to subtract for wrong MCQ (e.g. 1 means -1)
  unattempted: number;
  numericalWrong?: number; // optional override for wrong NUMERICAL questions (defaults to wrong)
}

export interface InstituteProfile {
  name: string;
  tagline: string;
  logoDataUrl: string | null; // compressed <= 40 KB
  primaryColor: string;
  contactWhatsApp: string;
  createdAt: number;
}

export interface TestDocument {
  id?: string;
  teacherUid: string;
  instituteName: string;
  instituteLogo: string | null;
  primaryColor: string;
  joinCode: string; // 6-char uppercase unique code
  title: string;
  examPreset: ExamPreset;
  durationMinutes: number;
  markingScheme: MarkingScheme;
  status: TestStatus;
  instructions: string;
  questions: Question[];
  questionCount?: number;
  subjects?: string[];
  scheduleMode?: ScheduleMode;
  scheduledStart?: Timestamp | null;
  scheduledEnd?: Timestamp | null;
  createdAt: number;
  updatedAt?: number;
}

export interface CandidateInfo {
  studentName: string;
  rollNumber: string;
  batchName: string;
}

export interface SubjectBreakdownItem {
  subject: string;
  total: number;
  gradedTotal: number;
  correct: number;
  wrong: number;
  skipped: number;
  pendingKey: number;
  score: number;
  maxScore: number;
  negativeMarks: number;
  accuracy: number;
}

export interface TopicStat {
  subject: string;
  topic: string;
  total: number;
  correct: number;
  wrong: number;
  skipped: number;
  accuracy: number;
}

export interface AISummary {
  strongestTopics: string;
  weakestTopics: string;
  negativeMarkingImpact: string;
  timeStrategy: string;
  actionPlan: string;
  generatedAt: number;
}

export interface SubmissionDocument {
  id?: string;
  studentName: string;
  rollNumber: string;
  batchName: string;
  startedAt: number;
  submittedAt: number;
  timeTakenSeconds: number;
  tabSwitchCount: number;
  answers: Record<string, string>;
  score: number;
  maxScore: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  pendingKeyCount: number;
  accuracy: number;
  subjectBreakdown: SubjectBreakdownItem[];
  topicStats?: TopicStat[];
  aiSummary: AISummary | null;
}

export interface LocalAttemptState {
  testId: string;
  studentName: string;
  rollNumber: string;
  batchName: string;
  startedAt: number;
  timeRemaining: number;
  currentSubject: Subject;
  currentQuestionIndex: number;
  userAnswers: Record<string, string>;
  questionStatus: Record<string, QuestionStatus>;
  tabSwitchCount: number;
  submittedSubmissionId?: string;
  lastSavedAt: number;
}

// ── Teacher Access Control & Licensing ───────────────────────────────────────

export type TeacherPlan = 'trial' | 'pay_per_test' | 'monthly' | 'exam_season' | 'custom';

export type TeacherAccessStatus = 'active' | 'trial' | 'paused';

export interface ApprovedTeacherRecord {
  email: string; // lowercase doc ID
  instituteName: string;
  plan: TeacherPlan;
  status: TeacherAccessStatus;
  maxPdfs: number;
  pdfsParsed: number;
  expiresAt: number | null; // epoch ms
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export type TeacherGateReason =
  | 'ok'
  | 'super_admin'
  | 'unauthenticated'
  | 'pending'
  | 'paused'
  | 'expired'
  | 'limit_reached';
