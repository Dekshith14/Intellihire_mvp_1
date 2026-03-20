-- ============================================================
-- Migration: Add question_id to interview_messages
-- Allows linking messages to specific questions
-- Run: psql -U postgres -d intellihire -f migrate_add_question_id.sql
-- ============================================================

ALTER TABLE public.interview_messages
  ADD COLUMN IF NOT EXISTS question_id UUID REFERENCES public.interview_questions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_interview_messages_question_id ON public.interview_messages(question_id);

\echo 'Migration complete: question_id column added to interview_messages.'
