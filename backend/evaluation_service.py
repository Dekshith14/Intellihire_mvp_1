"""
evaluation_service.py — Structured Evaluation Pipeline for IntelliHire.

Pipeline stages:
  1. HARD VALIDATION   → reject empty / junk answers (score=0, no LLM call)
  2. SIMILARITY CHECK  → cosine similarity vs ideal answer (score=0 if < 0.30)
  3. STRICT LLM EVAL   → rubric-based scoring at temperature=0.1
  4. BACKEND AGGREGATE  → weighted formula, LLM never decides final score
"""

import json
import math
import re
from typing import Any, Dict, List, Optional

from llm_service import _chat, _extract_json

# ─────────────────────────────────────────────────────────────────────────────
# 1. HARD VALIDATION LAYER
# ─────────────────────────────────────────────────────────────────────────────

REJECT_PHRASES = [
    "i don't know",
    "i dont know",
    "no idea",
    "not sure",
    "i have no idea",
    "no answer",
    "n/a",
    "na",
    "none",
    "idk",
    "pass",
    "skip",
    "can't answer",
    "cant answer",
    "i don't understand",
    "dont understand",
    "no comment",
    "nothing",
]

MIN_WORD_COUNT = 10  # Answers shorter than this are auto-rejected


def validate_answer(answer: Optional[str]) -> Dict[str, Any]:
    """
    Returns {"valid": True} or {"valid": False, "reason": "...", "score": 0}.
    If invalid, the pipeline short-circuits without calling the LLM.
    """
    if not answer or not answer.strip():
        return {"valid": False, "reason": "Empty answer", "score": 0, "feedback": "No answer was provided."}

    # Strip conversational markers to get the true answer length
    # Remove markers like [Initial Answer] or [Follow-up 1]
    raw_text = re.sub(r'\[(?:Initial Answer|Follow-up \d+)\]', '', answer or "", flags=re.IGNORECASE)
    cleaned = raw_text.strip().lower()

    if not cleaned:
        return {"valid": False, "reason": "Empty answer after stripping markers", "score": 0, "feedback": "No answer was provided."}

    # Check reject phrases
    for phrase in REJECT_PHRASES:
        if phrase in cleaned and len(cleaned) < len(phrase) + 15:
            # Short answers containing reject phrases are auto-failed
            return {
                "valid": False,
                "reason": f"Rejected phrase: '{phrase}'",
                "score": 0,
                "feedback": "Candidate skipped or was unable to provide an answer to this question.",
            }

    # Check word count
    word_count = len(cleaned.split())
    if word_count < MIN_WORD_COUNT:
        return {
            "valid": False,
            "reason": f"Too short ({word_count} words, minimum {MIN_WORD_COUNT})",
            "score": 0,
            "feedback": f"Candidate provided insufficient detail to properly evaluate this question ({word_count} words).",
        }

    return {"valid": True}


# ─────────────────────────────────────────────────────────────────────────────
# 2. SIMILARITY CHECK (lightweight TF-IDF cosine, no external libraries)
# ─────────────────────────────────────────────────────────────────────────────

SIMILARITY_THRESHOLD = 0.30


def _tokenize(text: str) -> List[str]:
    """Simple whitespace + punctuation tokenizer, lowercased."""
    if not text:
        return []
    return re.findall(r"[a-z0-9]+", text.lower())


def _term_freq(tokens: List[str]) -> Dict[str, float]:
    freq: Dict[str, float] = {}
    for t in tokens:
        freq[t] = freq.get(t, 0) + 1
    total = len(tokens) or 1
    return {k: v / total for k, v in freq.items()}


def cosine_similarity(text_a: str, text_b: str) -> float:
    """
    Compute cosine similarity between two texts using TF vectors.
    No external embedding model required — pure Python.
    Returns float in [0, 1].
    """
    tf_a = _term_freq(_tokenize(text_a))
    tf_b = _term_freq(_tokenize(text_b))

    # All unique terms
    all_terms = set(tf_a) | set(tf_b)
    if not all_terms:
        return 0.0

    dot = sum(tf_a.get(t, 0) * tf_b.get(t, 0) for t in all_terms)
    mag_a = math.sqrt(sum(v ** 2 for v in tf_a.values()))
    mag_b = math.sqrt(sum(v ** 2 for v in tf_b.values()))

    if mag_a == 0 or mag_b == 0:
        return 0.0

    return dot / (mag_a * mag_b)


def check_similarity(candidate_answer: str, ideal_answer: Optional[str]) -> Dict[str, Any]:
    """
    Compare candidate answer against the ideal answer.
    Returns {"pass": True, "similarity": float} or {"pass": False, ...}
    """
    if not ideal_answer or not ideal_answer.strip():
        # No ideal answer stored → skip this check
        return {"pass": True, "similarity": None, "reason": "No ideal answer to compare."}

    sim = cosine_similarity(candidate_answer, ideal_answer)
    sim_rounded = round(sim, 4)

    if sim < SIMILARITY_THRESHOLD:
        return {
            "pass": False,
            "similarity": sim_rounded,
            "score": 0,
            "feedback": (
                f"Answer is too far from expected content (similarity={sim_rounded:.0%}). "
                f"The answer may be off-topic or incomplete."
            ),
        }

    return {"pass": True, "similarity": sim_rounded}


# ─────────────────────────────────────────────────────────────────────────────
# 3. STRICT LLM EVALUATION (per-question, rubric-based)
# ─────────────────────────────────────────────────────────────────────────────

async def evaluate_single_question(
    question_text: str,
    question_type: str,
    difficulty: str,
    candidate_answer: str,
    ideal_answer: Optional[str],
    rubric: Optional[Dict[str, Any]],
    job_role: str,
) -> Dict[str, Any]:
    """
    Evaluate ONE question using KEY CONCEPT COVERAGE — the same approach
    used by Braintrust, Karat, and other real-world interview platforms.

    Philosophy:
      Every human answers differently. Instead of comparing word-for-word,
      we pre-define 3-5 key concepts a correct answer must demonstrate,
      then ask the LLM "did they show understanding of each concept?"
      Credit is given for ANY valid demonstration, regardless of phrasing.

    Returns: {"score": 0-100, "feedback": str, "rubric_breakdown": {...}}
    """
    # Extract key concepts from rubric (generated at question-creation time)
    key_concepts = []
    evaluation_guide = ""
    concept_weights = []

    if rubric and isinstance(rubric, dict):
        key_concepts    = rubric.get("key_concepts", [])
        evaluation_guide = rubric.get("evaluation_guide", "")
        concept_weights  = rubric.get("concept_weights", [])

    # Format key concepts for the prompt
    if key_concepts:
        concepts_text = "\n".join(
            f"  {i+1}. {c} (weight: {concept_weights[i] if i < len(concept_weights) else 'equal'}%)"
            for i, c in enumerate(key_concepts)
        )
        concepts_section = (
            f"\n\nKEY CONCEPTS TO CHECK (credit ANY valid demonstration of each concept):\n"
            f"{concepts_text}\n"
        )
        if evaluation_guide:
            concepts_section += f"\nEVALUATION GUIDE: {evaluation_guide}\n"
    else:
        # Fallback if no rubric yet — generic evaluation
        concepts_section = (
            "\n\nNo pre-defined concepts available. Evaluate based on:\n"
            "  technical correctness, conceptual understanding, and clarity.\n"
        )

    # Difficulty-specific scoring calibration
    score_guides = {
        "hard":   "Hard question: 90-100=mastery, 70-89=solid, 50-69=basic understanding, 20-49=partial, 0-19=incorrect",
        "medium": "Medium question: 90-100=excellent, 70-89=good, 50-69=adequate, 20-49=weak, 0-19=wrong/missing",
        "easy":   "Easy question: 90-100=complete, 70-89=mostly correct, 50-69=partial, 20-49=minimal, 0-19=wrong",
    }
    score_guide = score_guides.get(difficulty, score_guides["medium"])

    is_behavioral = question_type.lower() == "behavioral"

    if is_behavioral:
        system_content = (
            f"You are an expert technical interviewer evaluating a {job_role} candidate.\n"
            "This is a BEHAVIORAL question. Evaluate using the STAR method (Situation, Task, Action, Result) and check for Ownership ('I' vs 'We').\n"
            "Two candidates can give completely different answers and both be strong.\n"
            "Award full credit if the candidate demonstrates the competency, even in their own words.\n"
            "IMPORTANT TONE INSTRUCTION: Your feedback MUST be written in an objective, professional HR tone. Never be insulting, and never use phrases like 'buzzword-salad', 'hallucination', or 'cheating'. If candidates fail, simply state objectively which concepts were missing from their answer.\n\n"
            f"{score_guide}\n\n"
            "Return ONLY valid JSON:\n"
            "{\n"
            '  "analysis": "<Chain of Thought: Step 1: List the core concepts/actions the candidate actually mentioned. Step 2: Compare to the STAR rubric. Step 3: Assign a score based ONLY on this evidence>",\n'
            '  "score": <0-100>,\n'
            '  "feedback": "<2-3 sentences: what they showed, what they missed, focusing on STAR elements> (Professional HR Tone ONLY)",\n'
            '  "rubric_breakdown": {\n'
            '    "situation_task": <0-100 — did they clearly define the context?>,\n'
            '    "action_ownership": <0-100 — did they clearly state their personal actions and "I" statements?>,\n'
            '    "result_impact": <0-100 — what was the outcome, learning, or metric?>,\n'
            '    "communication": <0-100 — how clearly they communicated>\n'
            "  }\n"
            "}"
        )
    else:
        system_content = (
            f"You are an expert technical interviewer evaluating a {job_role} candidate.\n"
            "Your job is to assess CONCEPTUAL UNDERSTANDING, not exact wording.\n"
            "Two candidates can give completely different answers and both be correct.\n"
            "Award full credit if the candidate demonstrates the concept, even in their own words.\n"
            "CRITICAL OFF-TOPIC CHECK:\n"
            "1. If the candidate just drops buzzwords without coherent technical logic, FAIL THEM (score=0), but remain purely objective in the feedback.\n"
            "2. If the candidate answers a completely different question, FAIL THEM (score=0), even if their answer is technically true for the wrong topic.\n"
            "3. If the candidate states 'I don't know' but attempts a guess, evaluate the guess but cap the score at 40.\n"
            "IMPORTANT TONE INSTRUCTION: Your feedback MUST be written in an objective, professional HR tone. Never be insulting, and never use phrases like 'buzzword-salad', 'hallucination', or 'cheating'. If candidates fail, simply state objectively which concepts were missing from their answer.\n\n"
            f"{score_guide}\n\n"
            "Return ONLY valid JSON:\n"
            "{\n"
            '  "analysis": "<Chain of Thought: Step 1: List the core technical concepts the candidate actually mentioned. Step 2: Compare to the rubric. Step 3: Assign a score based ONLY on this evidence>",\n'
            '  "score": <0-100>,\n'
            '  "feedback": "<2-3 sentences: what they showed, what they missed> (Professional HR Tone ONLY)",\n'
            '  "rubric_breakdown": {\n'
            '    "concept_coverage": <0-100 — how many key concepts they demonstrated>,\n'
            '    "depth": <0-100 — how deep their understanding goes>,\n'
            '    "clarity": <0-100 — how clearly they communicated>,\n'
            '    "practical_application": <0-100 — can they apply this to real scenarios>\n'
            "  }\n"
            "}"
        )

    messages = [
        {
            "role": "system",
            "content": system_content,
        },
        {
            "role": "user",
            "content": (
                f"Job Role: {job_role}\n"
                f"Question Type: {question_type}\n"
                f"Difficulty: {difficulty}\n"
                f"Question: {question_text}\n"
                f"{concepts_section}\n"
                f"Candidate Answer:\n{candidate_answer}\n\n"
                "IMPORTANT: Credit any valid approach or terminology that demonstrates the concept. "
                "Do not penalize for using different tools or phrasing than listed."
            ),
        },
    ]

    raw = await _chat(messages, temperature=0.1)  # Low temp = consistent scoring
    parsed = _extract_json(raw)

    if not parsed:
        return {
            "score": 30,
            "feedback": "Evaluation could not be parsed. Assigned conservative score.",
            "rubric_breakdown": {
                "concept_coverage": 30,
                "depth": 30,
                "clarity": 30,
                "practical_application": 30,
            },
        }

    # Clamp score 0-100
    parsed["score"] = max(0, min(100, int(parsed.get("score", 0))))
    return parsed


# ─────────────────────────────────────────────────────────────────────────────
# 4. FULL PIPELINE — evaluates ALL questions for an interview
# ─────────────────────────────────────────────────────────────────────────────

# Weights for final score aggregation
CATEGORY_WEIGHTS = {
    "technical":  0.40,
    "coding":     0.35,
    "behavioral": 0.25,
}


async def evaluate_all_answers(
    job_role: str,
    candidate_name: str,
    questions: List[Dict[str, Any]],
    code_info: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Full evaluation pipeline:
      1. Validate each answer
      2. Similarity check against ideal answer
      3. LLM rubric evaluation (only if #1 and #2 pass)
      4. Backend aggregation (weighted formula)

    Returns the same shape the frontend expects:
      {per_question, technical_score, coding_score, behavioral_score,
       overall_score, recommendation, summary}
    """
    per_question_results: List[Dict[str, Any]] = []

    from statistics import stdev

    # Buckets for category score aggregation (now storing (score, difficulty) tuples)
    category_scores: Dict[str, List[tuple]] = {
        "technical": [],
        "coding": [],
        "behavioral": [],
    }

    all_scores_flat = []

    for idx, q in enumerate(questions):
        q_text   = q.get("question_text", "")
        q_type   = q.get("question_type", "technical")
        q_diff   = q.get("difficulty", "medium")
        answer   = q.get("candidate_answer")
        ideal    = q.get("ideal_answer")
        rubric   = q.get("rubric")

        print(f"  ├─ Q{idx+1} [{q_type}/{q_diff}]: evaluating...")

        # ── Stage 1: Hard Validation ──
        validation = validate_answer(answer)
        if not validation["valid"]:
            print(f"  │  └─ REJECTED: {validation['reason']}")
            per_question_results.append({
                "question_index": idx,
                "score": 0,
                "feedback": validation["feedback"],
                "stage_failed": "validation",
                "rubric_breakdown": None,
                "similarity": None,
            })
            category_scores[q_type].append((0, q_diff))
            all_scores_flat.append(0)
            continue

        # ── Stage 2: LLM Rubric Evaluation ──
        # (TF-IDF similarity gate removed — it incorrectly rejected good answers
        #  expressed in different words. The LLM evaluator below handles semantic
        #  comparison far more accurately.)
        llm_result = await evaluate_single_question(
            question_text=q_text,
            question_type=q_type,
            difficulty=q_diff,
            candidate_answer=answer,
            ideal_answer=ideal,
            rubric=rubric,
            job_role=job_role,
        )

        final_score = llm_result["score"]

        # Penalize coding questions if code tests failed
        if q_type == "coding" and code_info:
            total_passed = sum(c.get("passed_tests", 0) for c in code_info)
            total_tests  = sum(c.get("total_tests",  0) for c in code_info)
            if total_tests > 0:
                test_pass_rate = total_passed / total_tests
                # Blend LLM score (40%) with test pass rate (60%)
                code_test_score = int(test_pass_rate * 100)
                final_score = int(final_score * 0.4 + code_test_score * 0.6)

        final_score = max(0, min(100, final_score))

        print(f"  │  └─ Score: {final_score}/100")

        per_question_results.append({
            "question_index": idx,
            "score": final_score,
            "feedback": llm_result.get("feedback", ""),
            "stage_failed": None,
            "rubric_breakdown": llm_result.get("rubric_breakdown"),
            "similarity": None,  # TF-IDF gate removed — LLM handles semantic comparison
        })
        category_scores[q_type].append((final_score, q_diff))
        all_scores_flat.append(final_score)

    # ── Stage 4: Backend Aggregation ──
    print("  └─ Aggregating final scores...")

    tech_avg  = _safe_weighted_avg(category_scores["technical"])
    code_avg  = _safe_weighted_avg(category_scores["coding"])
    behav_avg = _safe_weighted_avg(category_scores["behavioral"])

    # Weighted overall score
    weighted_parts = []
    if tech_avg is not None:
        weighted_parts.append(("technical", tech_avg))
    if code_avg is not None:
        weighted_parts.append(("coding", code_avg))
    if behav_avg is not None:
        weighted_parts.append(("behavioral", behav_avg))

    if weighted_parts:
        total_weight = sum(CATEGORY_WEIGHTS[cat] for cat, _ in weighted_parts)
        overall_score = round(
            sum(CATEGORY_WEIGHTS[cat] * score for cat, score in weighted_parts) / total_weight
        )
    else:
        overall_score = 0

    # Recommendation based on overall score
    if overall_score >= 80:
        recommendation = "strongly_recommend"
    elif overall_score >= 60:
        recommendation = "recommend"
    elif overall_score >= 40:
        recommendation = "maybe"
    else:
        recommendation = "not_recommend"

    # Generate a short summary
    summary = _build_summary(candidate_name, overall_score, tech_avg, code_avg, behav_avg, recommendation)

    # Signal Quality (check variance to detect cheating or extreme gaps)
    variance_flag = "None"
    if len(all_scores_flat) > 2:
        try:
            score_std_dev = stdev(all_scores_flat)
            if score_std_dev > 30:
                variance_flag = f"High variance ({score_std_dev:.1f} deviation). Review needed. Candidate is highly inconsistent."
            elif score_std_dev > 20:
                variance_flag = f"Moderate variance ({score_std_dev:.1f}). Some spotty knowledge areas."
        except:
            pass

    return {
        "per_question":     per_question_results,
        "technical_score":  tech_avg or 0,
        "coding_score":     code_avg or 0,
        "behavioral_score": behav_avg or 0,
        "overall_score":    overall_score,
        "recommendation":   recommendation,
        "summary":          summary,
        "ai_insights":      variance_flag,  # Expose signal quality to frontend
    }


# ─────────────────────────────────────────────────────────────────────────────
# 5. GENERATE IDEAL ANSWERS + RUBRICS (called during question generation)
# ─────────────────────────────────────────────────────────────────────────────

async def generate_ideal_answer_and_rubric(
    question_text: str,
    question_type: str,
    difficulty: str,
    jd_text: str,
) -> Dict[str, Any]:
    """
    Generate KEY CONCEPTS + EVALUATION GUIDE for a question.

    Real-world approach (Braintrust/Karat):
      DON'T generate a single 'correct answer' — generate a list of KEY CONCEPTS
      that ANY valid answer should demonstrate. Different candidates phrase things
      differently; we evaluate concept coverage, not text similarity.

    Called once when questions are generated (not during evaluation).
    """
    messages = [
        {
            "role": "system",
            "content": (
                "You are a senior technical interviewer creating an evaluation rubric.\n"
                "Your goal: define what concepts a GOOD answer MUST demonstrate.\n"
                "Do NOT write a single correct answer — different candidates express\n"
                "the same knowledge in different words, and all should get credit.\n\n"
                "Return ONLY valid JSON:\n"
                "{\n"
                '  "key_concepts": [\n'
                '    "<concept 1 — what knowledge/skill this tests>",\n'
                '    "<concept 2>",\n'
                '    "<concept 3>",\n'
                '    "<concept 4 (optional)>"\n'
                '  ],\n'
                '  "concept_weights": [30, 25, 25, 20],\n'
                '  "evaluation_guide": "<1-2 sentences: what counts as demonstrating these, alternative valid approaches to credit>",\n'
                '  "ideal_answer": "<A reference answer for context — evaluator uses this to understand the question, NOT to compare word-for-word>",\n'
                '  "common_mistakes": ["<mistake 1>", "<mistake 2>"]\n'
                "}"
            ),
        },
        {
            "role": "user",
            "content": (
                f"Question Type: {question_type}\n"
                f"Difficulty: {difficulty}\n"
                f"Question: {question_text}\n\n"
                f"Job Description Context:\n{jd_text[:2000]}"
            ),
        },
    ]

    raw = await _chat(messages, temperature=0.2)  # Low temp = consistent rubrics
    parsed = _extract_json(raw)

    if not parsed or not parsed.get("key_concepts"):
        # Safe fallback — generic concept coverage rubric
        return {
            "ideal_answer": "",
            "key_concepts": ["Core concept understanding", "Practical application", "Communication clarity"],
            "concept_weights": [40, 35, 25],
            "evaluation_guide": "Credit any valid approach that demonstrates conceptual understanding.",
            "common_mistakes": [],
            "rubric": {
                "key_concepts": ["Core concept understanding", "Practical application", "Communication clarity"],
                "concept_weights": [40, 35, 25],
                "evaluation_guide": "Credit any valid approach that demonstrates conceptual understanding.",
            },
        }

    rubric = {
        "key_concepts":     parsed.get("key_concepts", []),
        "concept_weights":  parsed.get("concept_weights", []),
        "evaluation_guide": parsed.get("evaluation_guide", ""),
        "common_mistakes":  parsed.get("common_mistakes", []),
    }

    return {
        "ideal_answer": parsed.get("ideal_answer", ""),
        "rubric": rubric,
    }


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

def _safe_avg(scores: List[int]) -> Optional[int]:
    """Average of a list of ints, or None if empty."""
    if not scores:
        return None
    return round(sum(scores) / len(scores))


def _safe_weighted_avg(scores_with_diff: List[tuple]) -> Optional[int]:
    """
    Calculates difficulty-weighted average. 
    A 100 on Hard is weighted more heavily than a 100 on Easy.
    """
    if not scores_with_diff:
        return None
        
    weights = {"easy": 1.0, "medium": 1.25, "hard": 1.5}
    total_score = 0.0
    total_weight = 0.0
    
    for score, diff in scores_with_diff:
        w = weights.get((diff or "medium").lower(), 1.25)
        total_score += score * w
        total_weight += w
        
    if total_weight == 0:
        return 0
    return min(100, round(total_score / total_weight))


def _build_summary(
    candidate_name: str,
    overall: int,
    tech: Optional[int],
    code: Optional[int],
    behav: Optional[int],
    recommendation: str,
) -> str:
    """Build a deterministic 2-3 sentence summary — no LLM needed."""
    rec_labels = {
        "strongly_recommend": "Strongly Recommended",
        "recommend": "Recommended",
        "maybe": "Borderline",
        "not_recommend": "Not Recommended",
    }
    parts = []
    if tech is not None:
        parts.append(f"Technical: {tech}/100")
    if code is not None:
        parts.append(f"Coding: {code}/100")
    if behav is not None:
        parts.append(f"Behavioral: {behav}/100")

    score_line = ", ".join(parts) if parts else "No scores available"
    rec_label = rec_labels.get(recommendation, recommendation)

    return (
        f"{candidate_name} scored {overall}/100 overall. "
        f"Breakdown — {score_line}. "
        f"Verdict: {rec_label}."
    )
