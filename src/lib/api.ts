/**
 * src/lib/api.ts — Local backend API layer.
 *
 * All Supabase calls (supabase.from / supabase.functions.invoke / direct fetch)
 * are replaced with calls to the local FastAPI backend via the shim client
 * or direct REST calls to VITE_API_BASE_URL.
 *
 * The public function signatures are 100% preserved so no page/component changes.
 */
import { supabase, createClient, getStoredToken } from "@/integrations/backend/client";

const BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

// ── Candidate client (token-based, no JWT) ─────────────────────────────────

function candidateClient(token: string) {
  return createClient(BASE, "local-dev-key", {
    global: { headers: { "x-invite-token": token } },
  });
}

// ── Shared fetch with current JWT token ────────────────────────────────────

async function authFetch(path: string, options: RequestInit = {}) {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const res = await fetch(`${BASE}${path}`, { ...options, headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail ?? err.error ?? res.statusText);
  }
  return res.json();
}

// ═══════════════════════════════════════════════════════════════════════════
// Recruiter: JD-based workflow
// ═══════════════════════════════════════════════════════════════════════════

export async function createInterviewFromJD(jdText: string) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");

  const inviteToken = crypto.randomUUID();

  const { data, error } = await supabase
    .from("interviews")
    .insert({
      user_id: user.id,
      candidate_name: "",
      candidate_email: "",
      job_role: "From JD",
      status: "pending",
      current_round: "technical",
      invite_token: inviteToken,
      jd_file_path: jdText.substring(0, 500),
    } as any)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function generateQuestions(interviewId: string, jdText: string, mode?: string) {
  const { data, error } = await supabase.functions.invoke("generate-questions", {
    body: { interview_id: interviewId, jd_text: jdText, mode },
  });
  if (error) throw error;
  return data;
}

export async function updateQuestionSelection(interviewId: string, questions: any[]) {
  for (const q of questions) {
    const table = q.question_type === "coding" ? "coding_questions" : "interview_questions";
    await authFetch(`/rest/v1/${table}/${q.id}`, {
      method: "PATCH",
      body: JSON.stringify({ selected: q.selected }),
    });
  }
}

export async function getInterviewQuestions(interviewId: string) {
  const { data, error } = await (supabase as any)
    .from("interview_questions")
    .select("*")
    .eq("interview_id", interviewId)
    .order("order_index", { ascending: true });
  if (error) throw error;
  return data;
}

export async function generateInterviewLink(interviewId: string) {
  const { data, error } = await supabase
    .from("interviews")
    .select("invite_token")
    .eq("id", interviewId)
    .single();
  if (error) throw error;
  return `${window.location.origin}/take-interview?token=${(data as any).invite_token}`;
}

// ═══════════════════════════════════════════════════════════════════════════
// Candidate: question-based test (invite token, no JWT)
// ═══════════════════════════════════════════════════════════════════════════

export async function getCandidateQuestions(token: string) {
  const client = candidateClient(token);
  // Get interview first
  const { data: interview, error: intErr } = await (client as any)
    .from("interviews")
    .select("id")
    .eq("invite_token", token)
    .single();
  if (intErr) throw intErr;

  const { data, error } = await (client as any)
    .from("interview_questions")
    .select("*")
    .eq("interview_id", interview.id)
    .eq("selected", true)
    .order("order_index", { ascending: true });
  if (error) throw error;
  return data;
}

export async function submitCandidateAnswer(token: string, questionId: string, answer: string) {
  const res = await fetch(`${BASE}/rest/v1/interview_questions/${questionId}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      "x-invite-token": token,
    },
    body: JSON.stringify({ candidate_answer: answer }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail ?? err.error ?? "Failed to submit answer");
  }
}

export async function saveCandidateDetails(
  token: string,
  name: string,
  email: string,
  experience: string,
) {
  // Get interview id from token
  const r = await fetch(`${BASE}/rest/v1/interviews/by-token/${token}`);
  if (!r.ok) throw new Error("Interview not found");
  const interview = await r.json();

  const res = await fetch(`${BASE}/rest/v1/interviews/by-token/${token}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      "x-invite-token": token,
    },
    body: JSON.stringify({
      candidate_name: name,
      candidate_email: email,
      candidate_experience: experience,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail ?? err.error ?? "Failed to save details");
  }
}

export async function submitInterviewForScoring(interviewId: string) {
  const { data, error } = await supabase.functions.invoke("score-answers", {
    body: { interview_id: interviewId },
  });
  if (error) throw error;
  return data;
}

// ═══════════════════════════════════════════════════════════════════════════
// AI Interview (legacy / shared)
// ═══════════════════════════════════════════════════════════════════════════

export async function sendInterviewMessage(
  interviewId: string,
  message: string | null,
  round: string,
  jobRole: string,
  inviteToken?: string,
) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (inviteToken) headers["x-invite-token"] = inviteToken;

  const res = await fetch(`${BASE}/functions/v1/ai-interview`, {
    method: "POST",
    headers,
    body: JSON.stringify({ interview_id: interviewId, message, round, job_role: jobRole }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail ?? "Failed to send message");
  }
  return res.json();
}

export async function startInterview(interviewId: string, round: string, jobRole: string) {
  const { data, error } = await supabase.functions.invoke("ai-interview", {
    body: { interview_id: interviewId, message: null, round, job_role: jobRole },
  });
  if (error) throw error;
  return data;
}

// ═══════════════════════════════════════════════════════════════════════════
// Code execution
// ═══════════════════════════════════════════════════════════════════════════

export async function executeCode(
  interviewId: string,
  code: string,
  language: string,
  testCases?: any[],
  inviteToken?: string,
) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };

  if (inviteToken) {
    headers["x-invite-token"] = inviteToken;
  } else {
    const token = getStoredToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;
  }

  const response = await fetch(`${BASE}/functions/v1/execute-code`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      interview_id: interviewId,
      code,
      language,
      test_cases: testCases,
    }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ error: "Code execution failed" }));
    // Handle FastAPI 422 detail array or other object-based errors
    let errorMessage = "Code execution failed";
    if (typeof err.detail === 'string') errorMessage = err.detail;
    else if (Array.isArray(err.detail)) errorMessage = `Validation Error: ${JSON.stringify(err.detail)}`;
    else if (err.error) errorMessage = err.error;
    else if (err.message) errorMessage = err.message;
    
    throw new Error(errorMessage);
  }
  return response.json();
}

// ═══════════════════════════════════════════════════════════════════════════
// Coding Round (NEW)
// ═══════════════════════════════════════════════════════════════════════════

export async function getCodingQuestions() {
  return authFetch("/rest/v1/coding_questions");
}

export async function getCodingQuestionsByInterview(interviewId: string) {
  const res = await fetch(`${BASE}/rest/v1/coding_questions/by-interview/${interviewId}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Failed to fetch questions" }));
    throw new Error(err.detail ?? "Failed to fetch questions");
  }
  return res.json();
}

export async function createCodingQuestion(question: any) {
  return authFetch("/rest/v1/coding_questions", {
    method: "POST",
    body: JSON.stringify(question),
  });
}

export async function parseCodingQuestions(file: File, interviewId?: string) {
  const token = getStoredToken();
  const formData = new FormData();
  formData.append("file", file);
  if (interviewId) formData.append("interview_id", interviewId);

  const res = await fetch(`${BASE}/functions/v1/parse-coding-questions`, {
    method: "POST",
    headers: {
      ...(token ? { "Authorization": `Bearer ${token}` } : {}),
    },
    body: formData,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Parsing failed" }));
    throw new Error(err.detail ?? "Failed to parse questions from file");
  }
  return res.json();
}

export async function generateCodingQuestionsFromJD(jdText: string) {
  return authFetch("/functions/v1/generate-coding-questions", {
    method: "POST",
    body: JSON.stringify({ jd_text: jdText }),
  });
}

export async function submitCodingSolution(token: string, payload: { interview_id: string, question_id: string, code: string, language: string }) {
  const res = await fetch(`${BASE}/functions/v1/submit-coding-solution`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-invite-token": token,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Submission failed" }));
    throw new Error(err.detail ?? "Failed to submit solution");
  }
  return res.json();
}

export async function getCodingResults(interviewId: string) {
  return authFetch(`/rest/v1/coding_results/${interviewId}`);
}

// ═══════════════════════════════════════════════════════════════════════════
// Evaluation
// ═══════════════════════════════════════════════════════════════════════════

export async function evaluateInterview(interviewId: string) {
  const { data, error } = await supabase.functions.invoke("evaluate-interview", {
    body: { interview_id: interviewId },
  });
  if (error) throw error;
  return data;
}

// ═══════════════════════════════════════════════════════════════════════════
// Interview CRUD
// ═══════════════════════════════════════════════════════════════════════════

export async function createInterview(
  jobRole: string,
  candidateName?: string,
  candidateEmail?: string,
) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");

  const inviteToken = crypto.randomUUID();

  const { data, error } = await supabase
    .from("interviews")
    .insert({
      user_id: user.id,
      candidate_name: candidateName || "",
      candidate_email: candidateEmail || "",
      job_role: jobRole,
      status: "pending",
      current_round: "technical",
      invite_token: inviteToken,
    } as any)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function getInterviewByToken(token: string) {
  const res = await fetch(`${BASE}/rest/v1/interviews/by-token/${token}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Not found" }));
    throw new Error(err.detail ?? "Interview not found");
  }
  return res.json();
}

export async function updateInterviewStatus(
  id: string,
  status: string,
  inviteToken?: string,
) {
  if (inviteToken) {
    const res = await fetch(`${BASE}/rest/v1/interviews/by-token/${inviteToken}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "x-invite-token": inviteToken,
      },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: res.statusText }));
      throw new Error(err.detail ?? "Update failed");
    }
    return res.json();
  }

  const { data, error } = await supabase
    .from("interviews")
    .update({ status } as any)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function getInterviews() {
  const { data, error } = await supabase
    .from("interviews")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function getInterview(id: string) {
  const { data, error } = await supabase
    .from("interviews")
    .select("*")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}

export async function getInterviewMessages(interviewId: string) {
  const { data, error } = await supabase
    .from("interview_messages")
    .select("*")
    .eq("interview_id", interviewId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data;
}

export async function extractText(file: File) {
  const token = getStoredToken();
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch(`${BASE}/functions/v1/extract-text`, {
    method: "POST",
    headers: {
      ...(token ? { "Authorization": `Bearer ${token}` } : {}),
    },
    body: formData,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: "Extraction failed" }));
    throw new Error(err.detail ?? "Failed to extract text from file");
  }
  const data = await res.json();
  return data.text;
}
