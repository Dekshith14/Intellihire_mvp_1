/**
 * VoiceInterviewAgent — Bulletproof AI Interview Engine
 *
 * Architecture decisions:
 * - sendToAI is stored in a ref (sendRef.current), never useCallback.
 *   This means the function is ALWAYS reading the latest state via refs.
 *   Zero stale closure bugs possible.
 * - currentRoundRef tracks the round. All API calls read from it directly.
 * - inFlightRef is a hard mutex — only one AI request at a time, ever.
 * - Round transition: AI's last technical message naturally bridges to behavioral.
 *   After speech ends, we update round ref and immediately call behavioral intro.
 *   No splash screens, no delays — seamless like a real human interviewer.
 */

import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Mic, MicOff, VolumeX, CheckCircle2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { sendInterviewMessage } from "@/lib/api";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Message { role: "ai" | "user"; content: string; }

interface InterviewMeta {
  focusing_on?: string;
  current_question_index?: number;
  follow_up_count?: number;
  total_questions?: number;  // actual HR-selected count for this round
}

interface Props {
  interviewId: string;
  inviteToken: string;
  jobRole: string;
  initialRound?: string;
  candidateName?: string;
  onAdvance: (next: string) => void;
  onComplete: () => void;
}

// ─── AI Orb ───────────────────────────────────────────────────────────────────

function AIOrb({ speaking, listening, thinking }: { speaking: boolean; listening: boolean; thinking: boolean }) {
  return (
    <div className="relative flex items-center justify-center w-52 h-52">
      <AnimatePresence>
        {speaking && [1, 2, 3].map(i => (
          <motion.div key={i} className="absolute rounded-full border border-cyan-400/25"
            initial={{ width: 200, height: 200, opacity: 0.5 }}
            animate={{ width: 200 + i * 55, height: 200 + i * 55, opacity: 0 }}
            transition={{ duration: 1.8, repeat: Infinity, delay: i * 0.38, ease: "easeOut" }}
          />
        ))}
        {listening && [1, 2].map(i => (
          <motion.div key={`l${i}`} className="absolute rounded-full border border-emerald-400/35"
            initial={{ width: 200, height: 200, opacity: 0.4 }}
            animate={{ width: 200 + i * 45, height: 200 + i * 45, opacity: 0 }}
            transition={{ duration: 1.3, repeat: Infinity, delay: i * 0.28, ease: "easeOut" }}
          />
        ))}
      </AnimatePresence>

      <motion.div
        className="relative w-44 h-44 rounded-full flex items-center justify-center overflow-hidden shadow-2xl"
        animate={{
          boxShadow: speaking
            ? ["0 0 40px rgba(34,211,238,0.35)", "0 0 90px rgba(34,211,238,0.6)", "0 0 40px rgba(34,211,238,0.35)"]
            : listening
            ? ["0 0 30px rgba(52,211,153,0.3)", "0 0 65px rgba(52,211,153,0.5)", "0 0 30px rgba(52,211,153,0.3)"]
            : ["0 0 15px rgba(99,102,241,0.15)", "0 0 25px rgba(99,102,241,0.2)", "0 0 15px rgba(99,102,241,0.15)"],
        }}
        transition={{ duration: 2, repeat: Infinity }}
      >
        <div className={`absolute inset-0 transition-all duration-700 ${
          speaking ? "bg-gradient-to-br from-cyan-900/80 to-blue-900/80"
          : listening ? "bg-gradient-to-br from-emerald-900/80 to-teal-900/80"
          : "bg-gradient-to-br from-slate-800/90 to-indigo-950/90"
        }`} />

        {/* Speaking waveform */}
        {speaking && (
          <div className="relative flex items-center gap-[3px] h-16">
            {[3,7,5,10,6,9,4,8,5,7,3,6,4].map((h, i) => (
              <motion.div key={i} className="w-[5px] rounded-full bg-cyan-300"
                animate={{ scaleY: [0.3, 1, 0.3] }}
                style={{ height: `${h * 4}px`, transformOrigin: "center" }}
                transition={{ duration: 0.45 + i * 0.04, repeat: Infinity, ease: "easeInOut", delay: i * 0.03 }}
              />
            ))}
          </div>
        )}
        {/* Listening waveform */}
        {!speaking && listening && (
          <div className="relative flex items-center gap-1 h-16">
            {[4,6,9,11,6,4].map((h, i) => (
              <motion.div key={i} className="w-[7px] rounded-full bg-emerald-400"
                animate={{ scaleY: [0.2, 1, 0.2] }}
                style={{ height: `${h * 4}px`, transformOrigin: "center" }}
                transition={{ duration: 0.38 + i * 0.07, repeat: Infinity, ease: "easeInOut", delay: i * 0.06 }}
              />
            ))}
          </div>
        )}
        {/* Thinking dots */}
        {thinking && !speaking && !listening && (
          <div className="flex gap-2 items-center">
            {[0, 1, 2].map(i => (
              <motion.div key={i} className="w-3 h-3 rounded-full bg-indigo-400"
                animate={{ y: [0, -10, 0], opacity: [0.4, 1, 0.4] }}
                transition={{ duration: 0.75, repeat: Infinity, delay: i * 0.18 }}
              />
            ))}
          </div>
        )}
        {/* Idle */}
        {!speaking && !listening && !thinking && (
          <span className="text-3xl font-black text-white/20 select-none tracking-wider">AI</span>
        )}
      </motion.div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function VoiceInterviewAgent({
  interviewId, inviteToken, jobRole,
  candidateName = "Candidate", initialRound = "technical",
  onAdvance, onComplete,
}: Props) {
  const { toast } = useToast();

  // ── UI State ──
  const [messages, setMessages]       = useState<Message[]>([]);
  const [currentRound, setCurrentRound] = useState(initialRound);
  const [isSpeaking, setIsSpeaking]   = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isThinking, setIsThinking]   = useState(false);
  const [transcript, setTranscript]   = useState("");
  const [meta, setMeta]               = useState<InterviewMeta | null>(null);
  const [stage, setStage]             = useState<"intro" | "interviewing" | "closing">("intro");
  // total_questions comes from backend metadata — uses actual HR-selected count per round
  const totalQs = meta?.total_questions ?? 5;

  // ── Refs (never stale, safe in all async callbacks) ──
  const inFlightRef    = useRef(false);        // Hard mutex
  const roundRef       = useRef(initialRound); // Always the current round
  const recognitionRef = useRef<any>(null);
  const transcriptRef  = useRef("");

  // Keep refs in sync
  useEffect(() => { transcriptRef.current = transcript; }, [transcript]);
  useEffect(() => {
    setCurrentRound(roundRef.current); // Keep display state in sync
  }, []);

  // ── TTS ──────────────────────────────────────────────────────────────────

  const speak = (text: string): Promise<void> => new Promise(resolve => {
    if (!("speechSynthesis" in window)) { resolve(); return; }
    window.speechSynthesis.cancel();

    const clean = text
      .replace(/\*\*/g, "").replace(/\*/g, "").replace(/`/g, "")
      .replace(/\[.*?\]/g, "").trim();

    const utt = new SpeechSynthesisUtterance(clean);
    utt.rate = 0.94; utt.pitch = 1.04; utt.volume = 1.0;

    // Pick best voice — wait for voices to load if needed
    const pickVoice = () => {
      const voices = window.speechSynthesis.getVoices();
      return voices.find(v =>
        v.name.includes("Google UK English Female") ||
        v.name.includes("Microsoft Aria Online") ||
        v.name.includes("Samantha") ||
        (v.lang === "en-GB" && !v.name.toLowerCase().includes("male"))
      ) || voices.find(v => v.lang.startsWith("en"));
    };

    const trySpeak = () => {
      const voice = pickVoice();
      if (voice) utt.voice = voice;
      utt.onstart = () => setIsSpeaking(true);
      utt.onend   = () => { setIsSpeaking(false); resolve(); };
      utt.onerror = () => { setIsSpeaking(false); resolve(); };
      window.speechSynthesis.speak(utt);
    };

    if (window.speechSynthesis.getVoices().length > 0) {
      trySpeak();
    } else {
      window.speechSynthesis.addEventListener("voiceschanged", trySpeak, { once: true });
    }
  });

  const stopSpeaking = () => {
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
  };

  // ── Core AI call — stored in ref so it's ALWAYS fresh, never stale ──────

  // We define it with useRef and reassign on every render.
  // This is the canonical pattern to avoid stale useCallback closures.
  const sendRef = useRef<(msg: string | null, roundOverride?: string) => Promise<void>>(null!);

  sendRef.current = async (msg: string | null, roundOverride?: string) => {
    if (inFlightRef.current) {
      console.warn("[AI] Blocked: already in flight.");
      return;
    }
    inFlightRef.current = true;
    setIsThinking(true);

    const round = roundOverride ?? roundRef.current;
    let handledTransition = false; // guard: prevents finally from double-releasing

    if (msg) {
      setMessages(prev => [...prev, { role: "user", content: msg }]);
    }

    try {
      const data = await sendInterviewMessage(interviewId, msg, round, jobRole, inviteToken);

      const aiText       = ((data.response as string) || "Let's continue.").trim();
      const newMeta      = (data.metadata || {}) as InterviewMeta;
      const shouldAdvance = data.shouldAdvance === true;
      // Only read nextRound when shouldAdvance is true — prevents false "completed" defaults
      const nextRound    = shouldAdvance ? ((data.nextRound as string) || "completed") : null;

      setMessages(prev => [...prev, { role: "ai", content: aiText }]);
      setMeta(newMeta);
      setTranscript("");

      // Stage update
      if (!msg && messages.length === 0) {
        setStage("intro");
      } else if (shouldAdvance && nextRound === "completed") {
        setStage("closing");   // Shows "Thank you" label on last AI card
      } else {
        setStage("interviewing");
      }

      setIsThinking(false);

      // Always wait for AI to finish speaking before any navigation
      await speak(aiText);

      if (shouldAdvance && nextRound === "completed") {
        // ── Interview over — call parent, done. ──────────────────────
        inFlightRef.current = false;
        handledTransition = true;
        onComplete();

      } else if (shouldAdvance && nextRound) {
        // ── Round transition (technical → behavioral) ──────────────────
        // AI already said the bridge ("We'll now shift to behavioral questions")
        // Fire behavioral intro immediately — no splash, no timer.
        onAdvance(nextRound);
        if (nextRound === "coding") {
            inFlightRef.current = false;
            handledTransition = true;
            return; // EXIT - parent will switch views
        }
        roundRef.current = nextRound;
        setCurrentRound(nextRound);
        setMessages([]);
        setMeta(null);
        setStage("intro");
        inFlightRef.current = false;  // Release BEFORE recursive call
        handledTransition = true;
        await sendRef.current(null, nextRound);
      }
      // else: normal Q&A — fall through to finally which releases inFlightRef

    } catch (err: any) {
      console.error("[AI] Error:", err);
      toast({
        title: "Connection issue",
        description: "Please check your connection and try again.",
        variant: "destructive",
      });
      setIsThinking(false);
    } finally {
      // Only release mutex here if a transition handler didn't already do it
      if (!handledTransition) {
        inFlightRef.current = false;
      }
    }
  };

  // Start on mount
  useEffect(() => {
    sendRef.current(null, initialRound);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Speech Recognition ───────────────────────────────────────────────────

  const startListening = () => {
    if (isSpeaking) stopSpeaking();
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      toast({ title: "Please use Chrome or Edge for voice input", variant: "destructive" });
      return;
    }
    if (recognitionRef.current) return;

    const r = new SR();
    r.lang = "en-US";
    r.continuous = true;
    r.interimResults = true;

    r.onstart  = () => setIsListening(true);
    r.onend    = () => { setIsListening(false); recognitionRef.current = null; };
    r.onerror  = (e: any) => {
      if (e.error !== "no-speech") console.warn("STT:", e.error);
      setIsListening(false);
      recognitionRef.current = null;
    };
    r.onresult = (e: any) => {
      let t = "";
      for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
      setTranscript(t);
    };

    recognitionRef.current = r;
    r.start();
  };

  const stopAndSend = () => {
    try { recognitionRef.current?.stop(); } catch (_) {}
    recognitionRef.current = null;
    setIsListening(false);

    const answer = transcriptRef.current.trim();
    if (!answer) {
      toast({ title: "No speech captured", description: "Please speak clearly and try again.", variant: "destructive" });
      return;
    }
    setTranscript("");
    sendRef.current(answer);
  };

  const cancelListening = () => {
    try { recognitionRef.current?.stop(); } catch (_) {}
    recognitionRef.current = null;
    setIsListening(false);
    setTranscript("");
  };

  // ── Derived ───────────────────────────────────────────────────────────────

  const lastAI   = [...messages].reverse().find(m => m.role === "ai");
  const lastUser = [...messages].reverse().find(m => m.role === "user");
  const qIdx  = meta?.current_question_index ?? 0;
  const fCount = meta?.follow_up_count ?? 0;
  const isTech = currentRound === "technical";
  const roundLabel = isTech ? "Technical Round" : "Behavioral Round";
  const accentColor = isTech ? "text-cyan-400" : "text-emerald-400";
  const cardGradient = isTech
    ? "from-cyan-950/60 to-blue-950/60 border-cyan-500/15"
    : "from-emerald-950/60 to-teal-950/60 border-emerald-500/15";

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen flex flex-col select-none" style={{
      background: "radial-gradient(ellipse at 20% 50%, rgba(30,27,75,0.9) 0%, rgba(2,2,10,1) 55%, rgba(10,20,35,1) 100%)"
    }}>

      {/* ── Top bar ── */}
      <div className="flex items-center justify-between px-8 py-4 border-b border-white/[0.06]">
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span className="text-[11px] font-bold uppercase tracking-[0.25em] text-white/40">Live Interview</span>
        </div>

        <div className={`flex items-center gap-2 text-xs font-semibold ${accentColor}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${isTech ? "bg-cyan-400" : "bg-emerald-400"}`} />
          {roundLabel}
        </div>

        <div className="text-[11px] text-white/25 font-mono tabular-nums">
          {meta
            ? `${Math.min(qIdx + 1, totalQs)} / ${totalQs}`
            : "—"
          }
          {fCount > 0 && <span className="ml-2 text-amber-400/60">follow-up {fCount}</span>}
        </div>
      </div>

      {/* ── Center ── */}
      <div className="flex-1 flex flex-col items-center justify-center gap-8 px-6 py-6">

        {/* Orb + status */}
        <div className="flex flex-col items-center gap-4">
          <AIOrb speaking={isSpeaking} listening={isListening} thinking={isThinking} />

          <div className="text-center min-h-[40px] flex flex-col items-center justify-center gap-1">
            <p className="text-sm font-medium text-white/60 tracking-wide">
              {isSpeaking   ? "Xevyte AI is speaking..."
              : isListening ? "Listening to your response..."
              : isThinking  ? "Analyzing..."
              : stage === "intro" ? "Starting your interview..."
              : "Your turn — tap to answer"}
            </p>
            {isSpeaking && (
              <button onClick={stopSpeaking}
                className="text-[11px] text-white/20 hover:text-white/45 transition-colors flex items-center gap-1">
                <VolumeX className="h-3 w-3" /> skip
              </button>
            )}
          </div>
        </div>

        {/* AI message card */}
        {lastAI && (
          <AnimatePresence mode="wait">
            <motion.div
              key={lastAI.content.slice(0, 25)}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.38 }}
              className={`w-full max-w-2xl rounded-2xl border bg-gradient-to-br backdrop-blur-sm p-6 ${cardGradient}`}
            >
              <p className={`text-[10px] font-bold uppercase tracking-[0.22em] mb-3 ${accentColor}`}>
                {fCount > 0
                  ? "🔍 Follow-up"
                  : stage === "intro"
                  ? "👋 Introduction"
                  : stage === "closing"
                  ? "🎉 Thank you"
                  : isTech ? "💡 Technical Question" : "🧠 Behavioral Question"}
              </p>
              <p className="text-white/88 text-[17px] leading-relaxed font-light">
                "{lastAI.content}"
              </p>
            </motion.div>
          </AnimatePresence>
        )}

        {/* Live transcript — fully editable so candidate can fix STT errors */}
        <AnimatePresence>
          {(isListening || transcript) && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.25 }}
              className="w-full max-w-2xl rounded-xl border border-emerald-500/20 bg-emerald-950/30 p-5"
            >
              <div className="flex items-center justify-between mb-2">
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-400/80">
                  🎙️ Your Response
                </p>
                {!isListening && transcript && (
                  <p className="text-[10px] text-white/30 italic">
                    ✏️ Tap to edit before submitting
                  </p>
                )}
                {isListening && (
                  <span className="text-[10px] text-emerald-400/50 animate-pulse">● recording</span>
                )}
              </div>

              {/* Editable textarea — candidate can fix misrecognised words */}
              <textarea
                value={transcript}
                onChange={e => {
                  // Allow manual edits — update state directly
                  setTranscript(e.target.value);
                }}
                readOnly={isListening} // Read-only while mic is live; editable after stopping
                rows={3}
                placeholder={isListening ? "Speak naturally, I'm listening..." : "Your answer will appear here..."}
                className={`w-full bg-transparent text-white/80 text-base leading-relaxed resize-none outline-none
                  placeholder:text-white/20 placeholder:italic
                  ${isListening ? "cursor-not-allowed" : "cursor-text focus:text-white/95"}
                  transition-colors duration-200`}
              />

              {!isListening && transcript && (
                <p className="text-[11px] text-white/20 mt-1">
                  Words look wrong? Edit them above, then submit.
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>


        {/* Previous answer faint echo */}
        {lastUser && !isListening && !transcript && stage === "interviewing" && (
          <p className="text-white/12 text-[12px] text-center max-w-xl italic line-clamp-1 px-4">
            You said: "{lastUser.content}"
          </p>
        )}
      </div>

      {/* ── Bottom controls ── */}
      <div className="pb-10 px-6 flex flex-col items-center gap-5">

        {/* Primary voice button */}
        {!isListening ? (
          <motion.button
            onClick={startListening}
            disabled={isSpeaking || isThinking}
            whileHover={isSpeaking || isThinking ? {} : { scale: 1.04 }}
            whileTap={isSpeaking || isThinking ? {} : { scale: 0.96 }}
            className={`flex items-center gap-3 px-12 py-[15px] rounded-full text-[14px] font-semibold tracking-wide transition-all duration-200 shadow-2xl
              ${isSpeaking || isThinking
                ? "bg-white/5 text-white/18 border border-white/8 cursor-not-allowed"
                : `bg-gradient-to-r ${isTech ? "from-cyan-500 to-blue-600 shadow-cyan-500/20 border-cyan-400/25" : "from-emerald-500 to-teal-600 shadow-emerald-500/20 border-emerald-400/25"} text-white border hover:brightness-110`
              }`}
          >
            <Mic className="h-5 w-5" />
            {isThinking ? "AI is thinking..."
              : isSpeaking ? "AI is speaking..."
              : "Tap to Answer"}
          </motion.button>
        ) : (
          <div className="flex items-center gap-3">
            <motion.button
              onClick={stopAndSend}
              disabled={!transcript.trim()}
              whileHover={transcript.trim() ? { scale: 1.04 } : {}}
              whileTap={transcript.trim() ? { scale: 0.96 } : {}}
              className={`flex items-center gap-3 px-10 py-[15px] rounded-full text-[14px] font-semibold tracking-wide transition-all shadow-2xl
                ${transcript.trim()
                  ? "bg-gradient-to-r from-emerald-500 to-teal-600 text-white border border-emerald-400/30 shadow-emerald-500/25 hover:brightness-110"
                  : "bg-white/5 text-white/18 border border-white/8 cursor-not-allowed"
                }`}
            >
              <CheckCircle2 className="h-5 w-5" />
              Submit Answer
            </motion.button>
            <motion.button
              onClick={cancelListening}
              whileTap={{ scale: 0.96 }}
              className="flex items-center gap-2 px-6 py-[15px] rounded-full text-white/35 hover:text-white/60 border border-white/10 text-sm transition-colors"
            >
              <MicOff className="h-4 w-4" /> Cancel
            </motion.button>
          </div>
        )}

        {/* Progress dots */}
        {meta && stage === "interviewing" && totalQs > 0 && (
          <div className="flex items-center gap-2">
            {Array.from({ length: totalQs }, (_, i) => (
              <motion.div
                key={i}
                animate={{
                  width: i === qIdx ? 28 : i < qIdx ? 20 : 14,
                  opacity: i < qIdx ? 0.8 : i === qIdx ? 1 : 0.2,
                }}
                transition={{ duration: 0.4 }}
                className={`h-1.5 rounded-full ${
                  i < qIdx ? "bg-emerald-400"
                  : i === qIdx ? (isTech ? "bg-cyan-400" : "bg-emerald-400")
                  : "bg-white/20"
                }`}
              />
            ))}
          </div>
        )}

        <p className="text-[10px] text-white/12 uppercase tracking-[0.2em]">
          {isListening
            ? "Speak clearly · tap Submit Answer when done"
            : "Xevyte AI Interview Platform"}
        </p>
      </div>
    </div>
  );
}
