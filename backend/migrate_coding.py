import asyncio
import os
from sqlalchemy import text
from database import AsyncSessionLocal
from config import settings

SQL = """
-- 1. Coding Questions table
CREATE TABLE IF NOT EXISTS public.coding_questions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id UUID REFERENCES public.interviews(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  difficulty   TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
  description  TEXT NOT NULL,
  constraints  TEXT,
  starter_code JSONB NOT NULL DEFAULT '{}',
  created_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
  selected     BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Coding Test Cases table
CREATE TABLE IF NOT EXISTS public.coding_test_cases (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id     UUID NOT NULL REFERENCES public.coding_questions(id) ON DELETE CASCADE,
  input           TEXT NOT NULL,
  expected_output TEXT NOT NULL,
  is_hidden       BOOLEAN NOT NULL DEFAULT false
);

-- 3. Candidate Submissions
CREATE TABLE IF NOT EXISTS public.candidate_submissions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id UUID NOT NULL REFERENCES public.interviews(id) ON DELETE CASCADE,
  question_id  UUID NOT NULL REFERENCES public.coding_questions(id) ON DELETE CASCADE,
  code         TEXT NOT NULL,
  language     TEXT NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Coding Results
CREATE TABLE IF NOT EXISTS public.coding_results (
  submission_id   UUID PRIMARY KEY REFERENCES public.candidate_submissions(id) ON DELETE CASCADE,
  passed_cases    INTEGER NOT NULL DEFAULT 0,
  failed_cases    INTEGER NOT NULL DEFAULT 0,
  execution_time  TEXT,
  score           INTEGER NOT NULL DEFAULT 0
);

-- Add indexes
CREATE INDEX IF NOT EXISTS idx_coding_test_cases_question_id ON public.coding_test_cases(question_id);
CREATE INDEX IF NOT EXISTS idx_candidate_submissions_interview_id ON public.candidate_submissions(interview_id);
CREATE INDEX IF NOT EXISTS idx_candidate_submissions_question_id ON public.candidate_submissions(question_id);

-- Update interviews table current_round check
ALTER TABLE public.interviews DROP CONSTRAINT IF EXISTS interviews_round_check;
ALTER TABLE public.interviews ADD CONSTRAINT interviews_round_check CHECK (current_round IN ('technical', 'coding', 'behavioral'));
"""

async def run_migration():
    print(f"DATABASE_URL: {settings.DATABASE_URL.split('@')[1] if '@' in settings.DATABASE_URL else 'HIDDEN'}")
    print("Running coding round migration...")
    async with AsyncSessionLocal() as session:
        for statement in SQL.split(";"):
            stmt = statement.strip()
            if not stmt:
                continue
            try:
                await session.execute(text(stmt))
                print(f"Executed: {stmt[:50]}...")
            except Exception as e:
                await session.rollback()
                print(f"Error executing statement: {e}")
        await session.commit()
    print("Migration complete.")

if __name__ == "__main__":
    asyncio.run(run_migration())
