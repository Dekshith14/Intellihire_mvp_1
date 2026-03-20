import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { motion, AnimatePresence } from "framer-motion";
import {
  Brain, ArrowRight, Loader2, CheckCircle2, AlertCircle,
  Code2, Lightbulb, MessageSquare, Send, Clock, Play,
  Volume2, VolumeX, Mic, MicOff, Keyboard, Headphones, AudioLines,
  Pencil, RotateCcw, Video, Wifi, ShieldCheck,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  getInterviewByToken, getCandidateQuestions, submitCandidateAnswer,
  updateInterviewStatus, executeCode, saveCandidateDetails, submitInterviewForScoring,
} from "@/lib/api";
import VoiceInterviewAgent from "@/components/interview/VoiceInterviewAgent";
import CodeInterviewRound from "@/components/interview/CodeInterviewRound";
import { getCodingQuestionsByInterview } from "@/lib/api";

const typeIcons: Record<string, any> = {
  technical: Lightbulb,
  behavioral: MessageSquare,
};

const typeLabels: Record<string, string> = {
  technical: "Technical",
  behavioral: "Behavioral",
};

const TYPE_SORT_ORDER: Record<string, number> = {
  technical: 1,
  behavioral: 2,
};

interface Question {
  id: string;
  question_text: string;
  question_type: string;
  difficulty: string;
  candidate_answer: string | null;
  order_index: number;
}

// ─── Phase helpers ──────────────────────────────────────────────────────────
type Phase = 1 | 2 | 3;

const phaseConfig: Record<number, { label: string; icon: any; color: string; bgColor: string; description: string; questionType: string }> = {
  1: {
    label: "Technical Round",
    icon: Keyboard,
    color: "text-blue-400",
    bgColor: "bg-blue-500/10",
    description: "Read the technical question and type your answer",
    questionType: "technical",
  },
  2: {
    label: "Behavioral Round",
    icon: AudioLines,
    color: "text-emerald-400",
    bgColor: "bg-emerald-500/10",
    description: "Listen to the question, then speak your answer",
    questionType: "behavioral",
  },
  3: {
    label: "Coding Round",
    icon: Code2,
    color: "text-accent",
    bgColor: "bg-accent/10",
    description: "Solve a coding problem in the integrated editor",
    questionType: "coding",
  },
};

/**
 * Divide questions into 2 phases based on index.
 * Questions are pre-sorted: Technical → Behavioral
 * Phase 1 (Technical) = text-to-text
 * Phase 2 (Behavioral)= TTS + STT voice
 */
function getPhaseForIndex(idx: number, total: number): Phase {
  if (total <= 0) return 1;
  const p1End = Math.ceil(total / 2); // Split evenly between Tech and Behavioral
  if (idx < p1End) return 1;
  return 2;
}

export default function CandidateInterview() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const { toast } = useToast();

  const [interview, setInterview] = useState<any>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [showDetails, setShowDetails] = useState(true);
  const [showStart, setShowStart] = useState(false);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [showSystemCheck, setShowSystemCheck] = useState(false);

  // Phase transition splash
  const [showPhaseSplash, setShowPhaseSplash] = useState(false);
  const [splashPhase, setSplashPhase] = useState<Phase>(1);
  const prevPhaseRef = useRef<Phase>(1);

  // Candidate details
  const [candidateName, setCandidateName] = useState("");
  const [candidateEmail, setCandidateEmail] = useState("");
  const [candidateExperience, setCandidateExperience] = useState("");
  const [savingDetails, setSavingDetails] = useState(false);

  // Code editor state for coding questions
  const [codeContent, setCodeContent] = useState("");
  const [codeLanguage, setCodeLanguage] = useState("javascript");
  const [codeOutput, setCodeOutput] = useState("");
  const [runningCode, setRunningCode] = useState(false);

  // Audio/Speech states
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  // Phase 3 voice UI states
  const [showTranscriptEditor, setShowTranscriptEditor] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Agentic Voice Flow
  const [useVoiceAgent, setUseVoiceAgent] = useState(false);
  const [codingQuestions, setCodingQuestions] = useState<any[]>([]);
  const [currentCodingIdx, setCurrentCodingIdx] = useState(0);
  const [isCodingRound, setIsCodingRound] = useState(false);

  useEffect(() => {
    // Reset all state when token changes
    setInterview(null);
    setQuestions([]);
    setCurrentIdx(0);
    setAnswers({});
    setShowDetails(true);
    setShowStart(false);
    setSubmitted(false);
    setElapsed(0);
    setCandidateName("");
    setCandidateEmail("");
    setCandidateExperience("");
    setCodeContent("");
    setCodeOutput("");

    if (token) loadData();
    else setLoading(false);
  }, [token]);

  const loadData = async () => {
    try {
      const data = await getInterviewByToken(token!);
      setInterview(data);

      if (data.status === "completed") {
        setSubmitted(true);
        setShowDetails(false);
        setShowStart(false);
      } else if (data.status === "in_progress") {
        setShowDetails(false);
        setShowStart(false);
        if (data.current_round === "coding") {
          setIsCodingRound(true);
        } else {
          setUseVoiceAgent(true); // Restore premium AI voice interface
        }
      }

      if (data.current_round === "coding" || data.status === "in_progress") {
          const cqs = await getCodingQuestionsByInterview(data.id);
          setCodingQuestions(cqs);
      }

      const qs = await getCandidateQuestions(token!);

      // Sort by type: technical → behavioral
      // This ensures phases align with question types
      const sorted = [...(qs || [])].sort((a: Question, b: Question) => {
        const orderA = TYPE_SORT_ORDER[a.question_type] ?? 99;
        const orderB = TYPE_SORT_ORDER[b.question_type] ?? 99;
        if (orderA !== orderB) return orderA - orderB;
        return a.order_index - b.order_index; // preserve order within same type
      });
      setQuestions(sorted);

      const existingAnswers: Record<string, string> = {};
      (qs || []).forEach((q: Question) => {
        if (q.candidate_answer) existingAnswers[q.id] = q.candidate_answer;
      });
      setAnswers(existingAnswers);
    } catch (err: any) {
      toast({ title: "Invalid interview link", description: err.message, variant: "destructive" });
    }
    setLoading(false);
  };

  const handleSaveDetails = async () => {
    if (!candidateName.trim()) {
      toast({ title: "Please enter your name", variant: "destructive" });
      return;
    }
    if (!candidateEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidateEmail)) {
      toast({ title: "Please enter a valid email address", variant: "destructive" });
      return;
    }
    if (!candidateExperience.trim()) {
      toast({ title: "Please enter your experience", variant: "destructive" });
      return;
    }

    setSavingDetails(true);
    try {
      await saveCandidateDetails(token!, candidateName.trim(), candidateEmail.trim(), candidateExperience.trim());
      setShowDetails(false);
      setShowStart(true);
    } catch (err: any) {
      toast({ title: "Error saving details", description: err.message, variant: "destructive" });
    }
    setSavingDetails(false);
  };

  const handleStart = () => {
    setShowStart(false);       // ← HIDE start screen first
    setShowSystemCheck(true);  // ← THEN show system check
  };

  const handleSystemCheckComplete = async () => {
    if (!interview) return;
    setStarting(true);
    try {
      await updateInterviewStatus(interview.id, "in_progress", token!);
      setShowSystemCheck(false);
      setUseVoiceAgent(true); // Launch the AI voice interview
    } catch (err: any) {
      toast({ title: "Error starting interview", description: err.message, variant: "destructive" });
      // On error, let them retry - put start check back
      setShowSystemCheck(false);
      setShowStart(true);
    }
    setStarting(false);
  };

  // Timer
  useEffect(() => {
    if (!showDetails && !showStart && !submitted && !showPhaseSplash) {
      const timer = setInterval(() => setElapsed((e) => e + 1), 1000);
      return () => clearInterval(timer);
    }
  }, [showDetails, showStart, submitted, showPhaseSplash]);

  const formatTime = (s: number) => {
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, "0")}`;
  };

  const currentQ = questions[currentIdx];
  const currentType = currentQ?.question_type;
  const currentPhase = getPhaseForIndex(currentIdx, questions.length);

  // Phase transition detection
  useEffect(() => {
    if (!showDetails && !showStart && !submitted && currentQ) {
      if (currentPhase !== prevPhaseRef.current) {
        // Phase changed! Show splash screen
        setSplashPhase(currentPhase);
        setShowPhaseSplash(true);
        prevPhaseRef.current = currentPhase;
        // Stop any ongoing speech/listening
        stopSpeaking();
        stopListening();
      }
    }
  }, [currentIdx, showDetails, showStart, submitted]);

  const handleDismissSplash = () => {
    setShowPhaseSplash(false);
  };

  const handleAnswerChange = (value: string) => {
    if (!currentQ) return;
    setAnswers((prev) => ({ ...prev, [currentQ.id]: value }));
  };

  const handleSaveAndNext = async () => {
    if (!currentQ || !token) return;
    const answer = currentType === "coding" ? codeContent : (answers[currentQ.id] || "");
    if (!answer.trim()) {
      toast({ title: "Please provide an answer before proceeding", variant: "destructive" });
      return;
    }

    try {
      await submitCandidateAnswer(token, currentQ.id, answer);
      setAnswers((prev) => ({ ...prev, [currentQ.id]: answer }));

      // Stop speaking/listening before moving
      stopSpeaking();
      stopListening();

      if (currentIdx < questions.length - 1) {
        setCurrentIdx(currentIdx + 1);
        setCodeContent("");
        setCodeOutput("");
      }
    } catch (err: any) {
      toast({ title: "Error saving answer", description: err.message, variant: "destructive" });
    }
  };

  const handleRunCode = async () => {
    if (!codeContent.trim() || !interview) return;
    setRunningCode(true);
    setCodeOutput("Running...");
    try {
      const result = await executeCode(interview.id, codeContent, codeLanguage, undefined, token!);
      setCodeOutput(result.output || "No output");
    } catch (err: any) {
      setCodeOutput(`Error: ${err.message}`);
    }
    setRunningCode(false);
  };

  const handleSubmitInterview = async () => {
    if (!interview || !token) return;
    // Save current answer first
    if (currentQ) {
      const answer = currentType === "coding" ? codeContent : (answers[currentQ.id] || "");
      if (answer.trim()) {
        await submitCandidateAnswer(token, currentQ.id, answer);
      }
    }

    setSubmitting(true);
    try {
      await updateInterviewStatus(interview.id, "completed", token);
      try {
        await submitInterviewForScoring(interview.id);
      } catch (scoreErr) {
        console.warn("Auto-scoring failed, recruiter can trigger manually:", scoreErr);
      }
      toast({ title: "Interview submitted!", description: "Thank you for completing the assessment." });
      setSubmitted(true);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
    setSubmitting(false);
  };

  // ─── TTS (Text to Speech) — only Phase 2 & Phase 3 ─────────────────────────
  const speakQuestion = (text: string) => {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 0.9;
      utterance.pitch = 1.0;
      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utterance);
    } else {
      toast({ title: "Speech synthesis not supported", variant: "destructive" });
    }
  };

  const stopSpeaking = () => {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  // ─── STT (Speech to Text) — only Phase 3 ──────────────────────────────────
  const stopListening = () => {
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch (_) { }
      recognitionRef.current = null;
    }
    setIsListening(false);
  };

  const startVoiceTimer = () => {
    setVoiceSeconds(0);
    voiceTimerRef.current = setInterval(() => setVoiceSeconds((s) => s + 1), 1000);
  };

  const stopVoiceTimer = () => {
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
  };

  const toggleListening = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      toast({ title: "Speech recognition not supported in this browser", variant: "destructive" });
      return;
    }

    if (isListening) {
      stopListening();
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => {
      setIsListening(true);
      startVoiceTimer();
    };
    recognition.onend = () => {
      setIsListening(false);
      stopVoiceTimer();
      recognitionRef.current = null;
    };
    recognition.onerror = (event: any) => {
      console.error("Speech recognition error:", event.error);
      setIsListening(false);
      stopVoiceTimer();
      recognitionRef.current = null;
    };

    recognition.onresult = (event: any) => {
      let transcript = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      handleAnswerChange(transcript);
    };

    recognitionRef.current = recognition;
    recognition.start();

    // Auto-stop after 90 seconds
    setTimeout(() => {
      if (recognitionRef.current === recognition) {
        stopListening();
      }
    }, 90000);
  };

  // Auto-speak questions in Phase 2 & 3
  useEffect(() => {
    if (!showDetails && !showStart && !submitted && !showPhaseSplash && currentQ) {
      const phase = getPhaseForIndex(currentIdx, questions.length);
      if (phase === 2) {
        const t = setTimeout(() => speakQuestion(currentQ.question_text), 800);
        return () => clearTimeout(t);
      }
    }
  }, [currentIdx, showDetails, showStart, showPhaseSplash]);

  // Cleanup speech on unmount
  useEffect(() => {
    return () => {
      stopSpeaking();
      stopListening();
    };
  }, []);

  // ─── Renders ──────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!token || !interview) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-4">
        <div className="text-center">
          <AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
          <h2 className="text-lg font-semibold mb-2">Invalid Interview Link</h2>
          <p className="text-sm text-muted-foreground">This link is invalid or has expired.</p>
        </div>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center px-4">
        <motion.div 
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="text-center space-y-6 max-w-md w-full"
        >
          <div className="h-20 w-20 rounded-full bg-emerald-500/10 flex items-center justify-center mx-auto mb-2">
            <CheckCircle2 className="h-10 w-10 text-emerald-400" />
          </div>
          <div className="space-y-2">
            <h2 className="text-3xl font-bold tracking-tight">Interview Completed!</h2>
            <p className="text-muted-foreground italic">"Quality is not an act, it is a habit."</p>
            <p className="text-sm text-muted-foreground px-4">
              Thank you for your time, <span className="text-foreground font-semibold">{candidateName}</span>. 
              Your responses have been securely submitted to our specialized hiring panel.
            </p>
          </div>
          
          <div className="bg-secondary/30 rounded-2xl p-6 border border-border/50 text-left space-y-4 backdrop-blur-sm">
             <h4 className="text-xs font-bold uppercase tracking-widest text-primary flex items-center gap-2">
               <Clock className="h-3 w-3" />
               What happens next?
             </h4>
             <ul className="text-sm space-y-4 text-muted-foreground">
               <li className="flex gap-3">
                 <div className="h-5 w-5 rounded-full bg-primary/20 flex items-center justify-center shrink-0 mt-0.5">
                   <div className="h-1.5 w-1.5 rounded-full bg-primary" />
                 </div>
                 <span>Our engine is synthesizing your competency profile and technical insights.</span>
               </li>
               <li className="flex gap-3">
                 <div className="h-5 w-5 rounded-full bg-primary/20 flex items-center justify-center shrink-0 mt-0.5">
                   <div className="h-1.5 w-1.5 rounded-full bg-primary" />
                 </div>
                 <span>Hiring leads will review the generated evaluation alongside your session transcript.</span>
               </li>
               <li className="flex gap-3">
                 <div className="h-5 w-5 rounded-full bg-primary/20 flex items-center justify-center shrink-0 mt-0.5">
                   <div className="h-1.5 w-1.5 rounded-full bg-primary" />
                 </div>
                 <span>You will receive a formal update regarding your candidacy within 3-5 business days.</span>
               </li>
             </ul>
          </div>

          <div className="pt-6 space-y-4">
            <div className="h-px bg-border/50 w-full" />
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">
              We appreciate your interest in joining the team.
            </p>
          </div>
        </motion.div>
      </div>
    );
  }

  // ─── Candidate Details Screen ─────────────────────────────────────────────────
  if (showDetails) {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <div className="h-16 border-b border-border/50 bg-background/80 backdrop-blur-xl flex items-center px-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10">
              <Brain className="h-5 w-5 text-primary" />
            </div>
            <span className="text-lg font-bold tracking-tight text-foreground">InterviewAI</span>
          </div>
        </div>
        <div className="flex-1 flex items-center justify-center px-4">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-lg">
            <div className="card-elevated rounded-2xl border border-border/50 p-8">
              <div className="h-16 w-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-6">
                <Brain className="h-8 w-8 text-primary" />
              </div>
              <h2 className="text-2xl font-bold mb-2 text-center">Welcome, Candidate!</h2>
              <p className="text-sm text-muted-foreground mb-6 text-center">Please enter your details before starting the assessment</p>

              <div className="space-y-4 mb-6">
                <div>
                  <label className="text-sm font-medium mb-1.5 block">Full Name <span className="text-destructive">*</span></label>
                  <input
                    type="text"
                    value={candidateName}
                    onChange={(e) => setCandidateName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full h-10 rounded-xl bg-secondary border border-border/50 px-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium mb-1.5 block">Email Address <span className="text-destructive">*</span></label>
                  <input
                    type="email"
                    value={candidateEmail}
                    onChange={(e) => setCandidateEmail(e.target.value)}
                    placeholder="Enter your email address"
                    className="w-full h-10 rounded-xl bg-secondary border border-border/50 px-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium mb-1.5 block">Years of Experience <span className="text-destructive">*</span></label>
                  <input
                    type="text"
                    value={candidateExperience}
                    onChange={(e) => setCandidateExperience(e.target.value)}
                    placeholder="e.g., 3 years in full-stack development"
                    className="w-full h-10 rounded-xl bg-secondary border border-border/50 px-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50"
                  />
                </div>
              </div>

              <Button variant="hero" className="w-full h-12" onClick={handleSaveDetails} disabled={savingDetails}>
                {savingDetails ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                {savingDetails ? "Saving..." : "Continue to Assessment"}
                <ArrowRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  // ─── Start Screen ─────────────────────────────────────────────────────────────
  if (showStart) {
    const techCount = questions.filter((q) => q.question_type === "technical").length;
    const codingCount = questions.filter((q) => q.question_type === "coding").length;
    const behavioralCount = questions.filter((q) => q.question_type === "behavioral").length;

    const total = questions.length;
    const p1End = Math.ceil(total / 2);

    return (
      <div className="min-h-screen bg-background flex flex-col">
        <div className="h-16 border-b border-border/50 bg-background/80 backdrop-blur-xl flex items-center px-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10">
              <Brain className="h-5 w-5 text-primary" />
            </div>
            <span className="text-lg font-bold tracking-tight text-foreground">InterviewAI</span>
          </div>
        </div>
        <div className="flex-1 flex items-center justify-center px-4">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-lg">
            <div className="card-elevated rounded-2xl border border-border/50 p-8 text-center">
              <div className="h-16 w-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-6">
                <Brain className="h-8 w-8 text-primary" />
              </div>
              <h2 className="text-2xl font-bold mb-2">Technical Assessment</h2>
              <p className="text-sm text-muted-foreground mb-6">{questions.length} questions across 2 phases</p>

              {/* Question type breakdown */}
              <div className="bg-secondary/50 rounded-lg p-4 text-sm text-muted-foreground space-y-2 mb-4">
                {techCount > 0 && (
                  <div className="flex items-center gap-2">
                    <Lightbulb className="h-4 w-4 text-primary" />
                    {techCount} Technical Question{techCount > 1 ? "s" : ""}
                  </div>
                )}
                {codingCount > 0 && (
                  <div className="flex items-center gap-2">
                    <Code2 className="h-4 w-4 text-accent" />
                    {codingCount} Coding Question{codingCount > 1 ? "s" : ""} (with code editor)
                  </div>
                )}
                {behavioralCount > 0 && (
                  <div className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-success" />
                    {behavioralCount} Behavioral Question{behavioralCount > 1 ? "s" : ""}
                  </div>
                )}
              </div>

              {/* Phase breakdown */}
              <div className="rounded-xl border border-border/50 overflow-hidden mb-6">
                <div className="bg-secondary/30 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b border-border/50">
                  Interview Phases
                </div>
                <div className="divide-y divide-border/30">
                  {([1, 2]).map((phase) => {
                    const cfg = phaseConfig[phase];
                    const PhaseIcon = cfg.icon;
                    const start = phase === 1 ? 0 : p1End;
                    const end = phase === 1 ? p1End : total;
                    const count = end - start;
                    if (count <= 0) return null;
                    return (
                      <div key={phase} className="flex items-center gap-3 px-4 py-3">
                        <div className={`h-8 w-8 rounded-lg ${cfg.bgColor} flex items-center justify-center`}>
                          <PhaseIcon className={`h-4 w-4 ${cfg.color}`} />
                        </div>
                        <div className="flex-1 text-left">
                          <div className="text-sm font-medium text-foreground">Phase {phase}: {cfg.label}</div>
                          <div className="text-xs text-muted-foreground">{cfg.description}</div>
                        </div>
                        <div className="text-xs font-medium text-muted-foreground bg-secondary/60 px-2 py-1 rounded-md">
                          {count} Q{count > 1 ? "s" : ""}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <Button variant="hero" className="w-full h-12" onClick={handleStart} disabled={starting}>
                {starting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                {starting ? "Starting..." : "Begin Assessment"}
                <ArrowRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  if (showSystemCheck) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
        <SystemCheck onComplete={handleSystemCheckComplete} />
      </div>
    );
  }

  // ─── Phase Transition Splash Screen ───────────────────────────────────────────
  if (showPhaseSplash) {
    const cfg = phaseConfig[splashPhase];
    const PhaseIcon = cfg.icon;
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <div className="h-14 border-b border-border/50 bg-background/80 backdrop-blur-xl flex items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
              <Brain className="h-4 w-4 text-primary" />
            </div>
            <span className="text-base font-bold tracking-tight text-foreground">InterviewAI</span>
          </div>
          <div className="flex items-center gap-1.5 text-sm">
            <Clock className="h-3.5 w-3.5 text-primary" />
            <span className="font-mono font-semibold text-xs">{formatTime(elapsed)}</span>
          </div>
        </div>
        <div className="flex-1 flex items-center justify-center px-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: "spring", duration: 0.6 }}
            className="w-full max-w-md text-center"
          >
            <div className="card-elevated rounded-2xl border border-border/50 p-10">
              {/* Phase ring animation */}
              <div className="relative mx-auto mb-8 w-24 h-24">
                <motion.div
                  className={`absolute inset-0 rounded-full ${cfg.bgColor} border-2 border-current ${cfg.color}`}
                  initial={{ scale: 0 }}
                  animate={{ scale: [0, 1.2, 1] }}
                  transition={{ duration: 0.8, ease: "easeOut" }}
                />
                <div className="absolute inset-0 flex items-center justify-center">
                  <PhaseIcon className={`h-10 w-10 ${cfg.color}`} />
                </div>
              </div>

              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 }}
              >
                <div className={`text-xs font-bold uppercase tracking-widest ${cfg.color} mb-2`}>
                  Phase {splashPhase} of 3
                </div>
                <h2 className="text-2xl font-bold text-foreground mb-3">{cfg.label}</h2>
                <p className="text-sm text-muted-foreground mb-2">{cfg.description}</p>

                {splashPhase === 1 && (
                  <p className="text-xs text-muted-foreground/80 mb-6">
                    Technical Round: The AI will ask you technical questions. Respond using your voice. Your answers will be transcribed and evaluated.
                  </p>
                )}
                {splashPhase === 2 && (
                  <p className="text-xs text-muted-foreground/80 mb-6">
                    Behavioral Round: We'll discuss your background and soft skills. Speak naturally as if in a real conversation.
                  </p>
                )}
                {splashPhase === 3 && (
                  <p className="text-xs text-muted-foreground/80 mb-6">
                    Coding Round: You'll be given a coding challenge. Use the integrated Monaco Editor to write and test your solution.
                  </p>
                )}
              </motion.div>

              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.6 }}
              >
                <Button variant="hero" className="w-full h-12" onClick={handleDismissSplash}>
                  Continue to Phase {splashPhase}
                  <ArrowRight className="h-4 w-4 ml-1" />
                </Button>
              </motion.div>
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  // ─── Agentic Voice Interview Logic ──────────────────────────────────────────
  if (useVoiceAgent) {
    return (
      <VoiceInterviewAgent
        interviewId={interview.id}
        inviteToken={token!}
        jobRole={interview.job_role}
        candidateName={candidateName}
        initialRound={interview.current_round}
        onAdvance={async (next) => {
          if (next === "coding") {
            const cqs = await getCodingQuestionsByInterview(interview.id);
            setCodingQuestions(cqs);
            setIsCodingRound(true);
            setUseVoiceAgent(false);
          }
          toast({ title: `🎯 Moving to ${next} round...` });
        }}
        onComplete={() => setSubmitted(true)}
      />
    );
  }

  if (isCodingRound && codingQuestions.length > 0) {
    return (
      <CodeInterviewRound
        interviewId={interview.id}
        inviteToken={token!}
        question={codingQuestions[currentCodingIdx]}
        onComplete={() => {
          if (currentCodingIdx < codingQuestions.length - 1) {
            setCurrentCodingIdx(prev => prev + 1);
          } else {
            setSubmitted(true);
            setIsCodingRound(false);
          }
        }}
      />
    );
  }

  const isLastQuestion = currentIdx === questions.length - 1;
  const answeredCount = Object.keys(answers).length;
  const Icon = typeIcons[currentType] || Lightbulb;
  const phaseCfg = phaseConfig[currentPhase];
  const PhaseIcon = phaseCfg.icon;

  // Phase boundaries for progress visualization
  const total = questions.length;
  const p1End = Math.ceil(total / 2);

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Header */}
      <div className="h-14 border-b border-border/50 bg-background/80 backdrop-blur-xl flex items-center justify-between px-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
            <Brain className="h-4 w-4 text-primary" />
          </div>
          <span className="text-base font-bold tracking-tight text-foreground">InterviewAI</span>
        </div>

        {/* Phase badge */}
        <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full ${phaseCfg.bgColor} border border-current/10`}>
          <PhaseIcon className={`h-3.5 w-3.5 ${phaseCfg.color}`} />
          <span className={`text-xs font-semibold ${phaseCfg.color}`}>Phase {currentPhase}: {phaseCfg.label}</span>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-xs text-muted-foreground">
            Question {currentIdx + 1} / {questions.length}
          </div>
          <div className="flex items-center gap-1.5 text-sm">
            <Clock className="h-3.5 w-3.5 text-primary" />
            <span className="font-mono font-semibold text-xs">{formatTime(elapsed)}</span>
          </div>
        </div>
      </div>

      {/* Multi-phase progress bar */}
      <div className="h-1.5 bg-secondary flex">
        {/* Phase 1 segment */}
        <div className="relative" style={{ width: `${(p1End / total) * 100}%` }}>
          <div
            className="h-full bg-blue-500 transition-all duration-300"
            style={{
              width: currentIdx < p1End
                ? `${((currentIdx + 1) / p1End) * 100}%`
                : "100%",
            }}
          />
        </div>
        <div className="w-px bg-border/80" />
        {/* Phase 2 segment */}
        <div className="relative flex-1">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{
              width: currentIdx >= p1End
                ? `${((currentIdx - p1End + 1) / (total - p1End)) * 100}%`
                : "0%",
            }}
          />
        </div>
      </div>

      <div className="flex-1 flex flex-col lg:flex-row">
        {/* Question panel */}
        <div className={`flex-1 flex flex-col ${currentType === "coding" ? "lg:w-1/2" : ""}`}>
          <div className="flex-1 p-6 overflow-y-auto">
            <motion.div key={currentQ.id} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }}>
              {/* Question type + phase badge */}
              <div className="flex items-center gap-2 mb-4">
                <Icon className="h-4 w-4 text-primary" />
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {typeLabels[currentType]} • {currentQ.difficulty}
                </span>
              </div>

              {/* Question text */}
              <h3 className="text-lg font-semibold text-foreground mb-6 leading-relaxed flex items-start gap-3">
                <span className="flex-1">{currentQ.question_text}</span>
                {/* TTS button — only in Phase 2 */}
                {(currentPhase === 2) && (
                  <button
                    onClick={() => isSpeaking ? stopSpeaking() : speakQuestion(currentQ.question_text)}
                    className={`shrink-0 p-2 rounded-lg transition-colors ${isSpeaking ? "bg-primary/20 text-primary" : "hover:bg-secondary text-muted-foreground"}`}
                    title={isSpeaking ? "Stop reading" : "Read aloud"}
                  >
                    {isSpeaking
                      ? <VolumeX className={`h-5 w-5 animate-pulse`} />
                      : <Volume2 className="h-5 w-5" />}
                  </button>
                )}
              </h3>

              {/* Phase-specific hint */}
              <div className={`flex items-center gap-2 px-3 py-2 rounded-lg ${phaseCfg.bgColor} mb-4`}>
                <PhaseIcon className={`h-4 w-4 ${phaseCfg.color}`} />
                <span className={`text-xs font-medium ${phaseCfg.color}`}>{phaseCfg.description}</span>
              </div>

              {/* Answer area for non-coding questions */}
              {currentType !== "coding" && currentPhase === 1 && (
                <div className="relative group">
                  <textarea
                    value={answers[currentQ.id] || ""}
                    onChange={(e) => handleAnswerChange(e.target.value)}
                    placeholder="Type your answer here..."
                    rows={10}
                    className="w-full rounded-xl bg-secondary border border-border/50 px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50 resize-none"
                  />
                </div>
              )}

              {/* ─── Phase 2: Voice Interview UI ─── */}
              {currentType !== "coding" && currentPhase === 2 && (
                <div className="flex flex-col items-center">
                  {/* Microphone area */}
                  <div className="relative flex items-center justify-center my-6">
                    {/* Outer pulsing rings when recording */}
                    {isListening && (
                      <>
                        <motion.div
                          className="absolute w-44 h-44 rounded-full border-2 border-emerald-400/20"
                          animate={{ scale: [1, 1.5, 1], opacity: [0.5, 0, 0.5] }}
                          transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
                        />
                        <motion.div
                          className="absolute w-36 h-36 rounded-full border-2 border-emerald-400/30"
                          animate={{ scale: [1, 1.3, 1], opacity: [0.6, 0.1, 0.6] }}
                          transition={{ duration: 1.5, repeat: Infinity, ease: "easeInOut", delay: 0.3 }}
                        />
                        <motion.div
                          className="absolute w-28 h-28 rounded-full bg-emerald-500/10"
                          animate={{ scale: [1, 1.15, 1] }}
                          transition={{ duration: 1, repeat: Infinity, ease: "easeInOut" }}
                        />
                      </>
                    )}

                    {/* Main mic button */}
                    <button
                      onClick={toggleListening}
                      className={`relative z-10 w-24 h-24 rounded-full flex items-center justify-center transition-all duration-300 ${isListening
                        ? "bg-gradient-to-br from-red-500 to-red-600 text-white shadow-2xl shadow-red-500/30 scale-110"
                        : "bg-gradient-to-br from-emerald-500 to-emerald-600 text-white shadow-xl shadow-emerald-500/20 hover:shadow-2xl hover:shadow-emerald-500/30 hover:scale-105"
                        }`}
                    >
                      {isListening ? (
                        <MicOff className="h-10 w-10" />
                      ) : (
                        <Mic className="h-10 w-10" />
                      )}
                    </button>
                  </div>

                  {/* Status text & timer */}
                  <div className="text-center mb-4">
                    {isListening ? (
                      <motion.div
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                      >
                        <div className="flex items-center justify-center gap-2 mb-1">
                          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                          <span className="text-sm font-semibold text-red-400">Recording</span>
                          <span className="font-mono text-sm text-red-400/80">
                            {Math.floor(voiceSeconds / 60)}:{String(voiceSeconds % 60).padStart(2, "0")}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground">Speak clearly — tap the button when you're done</p>
                      </motion.div>
                    ) : (
                      <div>
                        {answers[currentQ.id] ? (
                          <p className="text-sm text-emerald-400 font-medium">✓ Answer recorded — tap mic to re-record</p>
                        ) : (
                          <p className="text-sm text-muted-foreground">Tap the microphone and speak your answer</p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Audio waveform bars when listening */}
                  {isListening && (
                    <div className="flex items-end justify-center gap-1 h-8 mb-4">
                      {Array.from({ length: 20 }).map((_, i) => (
                        <motion.div
                          key={i}
                          className="w-1 rounded-full bg-emerald-400"
                          animate={{
                            height: [4, Math.random() * 28 + 4, 4],
                          }}
                          transition={{
                            duration: 0.4 + Math.random() * 0.4,
                            repeat: Infinity,
                            delay: i * 0.05,
                            ease: "easeInOut",
                          }}
                        />
                      ))}
                    </div>
                  )}

                  {/* Live transcript */}
                  {(answers[currentQ.id] || isListening) && (
                    <div className="w-full mt-2">
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            {isListening ? "Live Transcript" : "Your Answer"}
                          </span>
                          {isListening && (
                            <span className="flex gap-0.5">
                              <span className="w-1 h-1 rounded-full bg-emerald-400 animate-bounce" style={{ animationDelay: "0ms" }} />
                              <span className="w-1 h-1 rounded-full bg-emerald-400 animate-bounce" style={{ animationDelay: "150ms" }} />
                              <span className="w-1 h-1 rounded-full bg-emerald-400 animate-bounce" style={{ animationDelay: "300ms" }} />
                            </span>
                          )}
                        </div>
                        {!isListening && answers[currentQ.id] && (
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => setShowTranscriptEditor(!showTranscriptEditor)}
                              className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-colors"
                            >
                              <Pencil className="h-3 w-3" />
                              {showTranscriptEditor ? "Done editing" : "Edit transcript"}
                            </button>
                            <button
                              onClick={() => { handleAnswerChange(""); setShowTranscriptEditor(false); }}
                              className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors"
                              title="Clear and re-record"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Clear
                            </button>
                          </div>
                        )}
                      </div>

                      {showTranscriptEditor && !isListening ? (
                        <textarea
                          value={answers[currentQ.id] || ""}
                          onChange={(e) => handleAnswerChange(e.target.value)}
                          rows={5}
                          className="w-full rounded-xl bg-secondary border border-emerald-500/30 px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500/50 resize-none"
                          placeholder="Edit your transcribed answer..."
                        />
                      ) : (
                        <div className={`w-full rounded-xl border px-4 py-3 text-sm leading-relaxed min-h-[80px] max-h-[200px] overflow-y-auto ${isListening
                          ? "bg-emerald-500/5 border-emerald-500/20 text-foreground"
                          : "bg-secondary/50 border-border/50 text-foreground/90"
                          }`}>
                          {answers[currentQ.id] || (
                            <span className="text-muted-foreground italic">Waiting for your voice...</span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Empty state — no answer yet and not listening */}
                  {!answers[currentQ.id] && !isListening && (
                    <div className="w-full mt-4 rounded-xl border border-dashed border-border/50 bg-secondary/20 px-6 py-8 text-center">
                      <AudioLines className="h-8 w-8 text-muted-foreground/40 mx-auto mb-3" />
                      <p className="text-sm text-muted-foreground">No answer recorded yet</p>
                      <p className="text-xs text-muted-foreground/60 mt-1">Tap the green microphone button above to start speaking</p>
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          </div>

          {/* Navigation */}
          <div className="p-4 border-t border-border/50 flex items-center justify-between">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => { stopSpeaking(); stopListening(); setCurrentIdx(Math.max(0, currentIdx - 1)); setCodeContent(""); setCodeOutput(""); }}
              disabled={currentIdx === 0}
            >
              Previous
            </Button>

            <div className="flex gap-2">
              {!isLastQuestion ? (
                <Button variant="hero" size="sm" onClick={handleSaveAndNext}>
                  Save & Next <ArrowRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              ) : (
                <Button variant="hero" size="sm" onClick={handleSubmitInterview} disabled={submitting}>
                  {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1" />}
                  Submit Assessment
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Code Editor (for coding questions) */}
        {currentType === "coding" && (
          <div className="lg:w-1/2 flex flex-col border-l border-border/50">
            <div className="flex items-center justify-between p-3 border-b border-border/50">
              <div className="flex items-center gap-2">
                <Code2 className="h-4 w-4 text-primary" />
                <span className="text-sm font-medium">Code Editor</span>
              </div>
              <select
                value={codeLanguage}
                onChange={(e) => setCodeLanguage(e.target.value)}
                className="h-7 rounded bg-secondary border border-border/50 px-2 text-xs text-foreground"
              >
                <option value="javascript">JavaScript</option>
                <option value="typescript">TypeScript</option>
                <option value="python">Python</option>
                <option value="java">Java</option>
                <option value="cpp">C++</option>
              </select>
            </div>

            <textarea
              value={codeContent}
              onChange={(e) => setCodeContent(e.target.value)}
              className="flex-1 p-4 bg-background font-mono text-sm text-foreground resize-none focus:outline-none min-h-[300px]"
              placeholder="// Write your solution here..."
              spellCheck={false}
            />

            {codeOutput && (
              <div className="p-3 border-t border-border/50 bg-secondary/30 max-h-32 overflow-y-auto">
                <pre className="text-xs font-mono text-foreground whitespace-pre-wrap">{codeOutput}</pre>
              </div>
            )}

            <div className="flex items-center gap-2 p-3 border-t border-border/50">
              <Button variant="hero" size="sm" onClick={handleRunCode} disabled={runningCode}>
                {runningCode ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Play className="h-3 w-3 mr-1" />}
                Run Code
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Sub-Components ───────────────────────────────────────────────────────────

function SystemCheck({ onComplete }: { onComplete: () => void }) {
  const [micState, setMicState] = useState<'pending' | 'success' | 'warning'>('pending');
  const [camState, setCamState] = useState<'pending' | 'success' | 'warning'>('pending');
  const [internetState, setInternetState] = useState<'pending' | 'success'>('pending');
  const [checksComplete, setChecksComplete] = useState(false);

  useEffect(() => {
    const runCheck = async () => {
      // Internet check (always succeeds if page loaded)
      setTimeout(() => setInternetState('success'), 600);

      // Microphone check - audio is important but non-blocking
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        setMicState('success');
        stream.getTracks().forEach(t => t.stop());
      } catch {
        setMicState('warning'); // Warn, don't block
      }

      // Camera check - completely optional for voice-only interview
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        setCamState('success');
        stream.getTracks().forEach(t => t.stop());
      } catch {
        setCamState('warning'); // Voice interview works without camera
      }

      // Mark checks as done after all complete
      setTimeout(() => setChecksComplete(true), 800);
    };
    runCheck();
  }, []);

  return (
    <motion.div 
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      className="card-elevated rounded-2xl border border-border/50 p-8 max-w-md w-full text-center space-y-6 shadow-2xl bg-background/50 backdrop-blur-2xl"
    >
      <div className="h-16 w-16 rounded-full bg-primary/10 flex items-center justify-center mx-auto">
        <ShieldCheck className="h-8 w-8 text-primary" />
      </div>
      <div className="space-y-2">
        <h3 className="text-xl font-bold tracking-tight">Pre-Interview Check</h3>
        <p className="text-sm text-muted-foreground">Quick environment verification before we begin.</p>
      </div>
      
      <div className="space-y-3 text-left">
        <CheckItem icon={Wifi} label="Internet Connection" state={internetState === 'success' ? 'success' : 'pending'} optional={false} />
        <CheckItem icon={Mic} label="Microphone" state={micState} optional={false} />
        <CheckItem icon={Video} label="Camera" state={camState} optional={true} />
      </div>

      {checksComplete && micState === 'warning' && (
        <div className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-400 text-left">
          ⚠️ Microphone not detected. Please ensure browser permissions are granted for voice responses. You can still proceed and grant permission when prompted.
        </div>
      )}

      <Button 
        variant="hero" 
        className="w-full h-12" 
        onClick={onComplete} 
        disabled={!checksComplete}
      >
        {!checksComplete ? (
          <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Checking setup...</>
        ) : (
          <>Continue to Interview<ArrowRight className="h-4 w-4 ml-2" /></>
        )}
      </Button>

      {checksComplete && (
        <p className="text-[10px] text-muted-foreground">This is a voice interview. Use <strong>Chrome or Edge</strong> for best experience.</p>
      )}
    </motion.div>
  );
}

function CheckItem({ icon: Icon, label, state, optional }: { icon: any, label: string, state: 'pending' | 'success' | 'warning', optional?: boolean }) {
  return (
    <div className="flex items-center justify-between p-4 rounded-xl bg-secondary/40 border border-border/50">
      <div className="flex items-center gap-3">
        <div className={`p-2 rounded-lg ${state === 'warning' ? 'bg-amber-500/10' : 'bg-primary/10'}`}>
          <Icon className={`h-4 w-4 ${state === 'warning' ? 'text-amber-400' : 'text-primary'}`} />
        </div>
        <div>
          <span className="text-sm font-medium">{label}</span>
          {optional && <span className="text-[10px] text-muted-foreground ml-2">(optional)</span>}
        </div>
      </div>
      {state === 'pending' 
        ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        : state === 'success' 
          ? <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          : <div className="flex items-center gap-1.5 text-xs text-amber-400 font-semibold">
              <AlertCircle className="h-3.5 w-3.5" />
              {optional ? "Not found" : "Unavailable"}
            </div>
      }
    </div>
  );
}
