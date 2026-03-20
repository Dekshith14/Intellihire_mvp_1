import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Navbar } from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { motion, AnimatePresence } from "framer-motion";
import {
  Brain, ArrowRight, Loader2, CheckCircle2, Copy, Link as LinkIcon,
  Upload, FileText, Trash2, Check, X, Code2, MessageSquare, Lightbulb,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import {
  createInterviewFromJD,
  generateQuestions,
  updateQuestionSelection,
  getInterviewQuestions,
  generateInterviewLink,
  extractText,
  parseCodingQuestions
} from "@/lib/api";

const typeIcons: Record<string, any> = {
  technical: Lightbulb,
  coding: Code2,
  behavioral: MessageSquare,
};

const typeColors: Record<string, string> = {
  technical: "bg-primary/10 text-primary",
  coding: "bg-accent/10 text-accent",
  behavioral: "bg-success/10 text-success",
};

const difficultyColors: Record<string, string> = {
  easy: "text-success",
  medium: "text-warning",
  hard: "text-destructive",
};

type Step = "upload" | "questions" | "link";
type QuestionSource = "hybrid" | "jd_only" | "coding_only";

export default function Interview() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [step, setStep] = useState<Step>("upload");
  const [questionSource, setQuestionSource] = useState<QuestionSource>("hybrid");
  const [file, setFile] = useState<File | null>(null);
  const [jdText, setJdText] = useState("");
  const [previewText, setPreviewText] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [interviewId, setInterviewId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<any[]>([]);
  const [generatedLink, setGeneratedLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [generatingLink, setGeneratingLink] = useState(false);
  const [expandedQuestion, setExpandedQuestion] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [user, authLoading, navigate]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;

    const validTypes = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "text/plain",
    ];
    if (!validTypes.includes(f.type)) {
      toast({ title: "Invalid file type", description: "Please upload a PDF, DOCX, or TXT file.", variant: "destructive" });
      return;
    }
    setFile(f);
    setParsing(true);

    try {
      const text = await extractText(f);
      setPreviewText("");
      setJdText(text); // Automatically use extracted text
      setShowPreview(false);
      toast({ title: "File parsed successfully" });
    } catch (err: any) {
      toast({ title: "Error reading file", description: err.message, variant: "destructive" });
      setFile(null);
    }
    setParsing(false);
  };

  const handleUploadCodingQuestions = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setParsing(true);
    try {
      let activeId = interviewId;
      if (!activeId) {
        // Create a dummy / placeholder interview if none exists yet to anchor the upload
        const interview = await createInterviewFromJD("Manual Question Upload");
        setInterviewId(interview.id);
        activeId = interview.id;
      }
      
      const resp = await parseCodingQuestions(f, activeId);
      if (resp.questions) {
        setQuestions((prev) => [
          ...prev,
          ...resp.questions.map((q: any) => ({ ...q, selected: true }))
        ]);
        toast({ title: `Successfully parsed ${resp.count} coding questions` });
      }
    } catch (err: any) {
      console.error("DEBUG: parseCodingQuestions failed:", err);
      toast({ title: "Error parsing coding questions", description: err.message, variant: "destructive" });
    }
    setParsing(false);
  };


  const handleGenerateQuestions = async () => {
    // Validation
    if (questionSource !== "coding_only" && !jdText.trim()) {
      toast({ title: "Please upload or paste a job description", variant: "destructive" });
      return;
    }
    const codingQuestionsCount = questions.filter(q => q.question_type === "coding" || q.type === "coding").length;
    if (questionSource === "hybrid" && codingQuestionsCount === 0) {
      toast({ title: "No coding questions", description: "Please upload at least one coding question for Hybrid mode", variant: "destructive" });
      return;
    }
    if (questionSource === "coding_only" && codingQuestionsCount === 0) {
      toast({ title: "No questions uploaded", description: "Please upload at least one coding question", variant: "destructive" });
      return;
    }
    
    if (!user) return;

    setGenerating(true);
    try {
      // Create/Update interview record first if not already created
      let activeId = interviewId;
      if (!activeId) {
        const interview = await createInterviewFromJD(jdText || "Manual Interview");
        setInterviewId(interview.id);
        activeId = interview.id;
      }

      // Generate questions (passes mode to backend)
      const result = await generateQuestions(activeId, jdText, questionSource);
      
      const allQuestions = [
        ...(result.questions || []),
        ...(result.coding_questions || [])
      ];

      setQuestions(allQuestions.map((q: any) => ({ ...q, selected: q.selected ?? true })));
      setStep("questions");
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
    setGenerating(false);
  };

  const toggleQuestion = (id: string) => {
    setQuestions((prev) =>
      prev.map((q) => (q.id === id ? { ...q, selected: !q.selected } : q))
    );
  };

  const selectAll = (type: string) => {
    setQuestions((prev) =>
      prev.map((q) => (q.question_type === type ? { ...q, selected: true } : q))
    );
  };

  const deselectAll = (type: string) => {
    setQuestions((prev) =>
      prev.map((q) => (q.question_type === type ? { ...q, selected: false } : q))
    );
  };

  const handleGenerateLink = async () => {
    const selectedQs = questions.filter((q) => q.selected);
    if (selectedQs.length === 0) {
      toast({ title: "Please select at least one question", variant: "destructive" });
      return;
    }
    if (!interviewId) return;

    setGeneratingLink(true);
    try {
      // Update selection in DB
      await updateQuestionSelection(interviewId, questions);

      // Generate link
      const link = await generateInterviewLink(interviewId);
      setGeneratedLink(link);
      setStep("link");
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
    setGeneratingLink(false);
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(generatedLink);
    setCopied(true);
    toast({ title: "Link copied to clipboard!" });
    setTimeout(() => setCopied(false), 2000);
  };

  const handleReset = () => {
    setStep("upload");
    setFile(null);
    setJdText("");
    setPreviewText("");
    setShowPreview(false);
    setQuestions([]);
    setInterviewId(null);
    setGeneratedLink("");
    setCopied(false);
    setQuestionSource("hybrid");
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const selectedCount = questions.filter((q) => q.selected).length;
  const groupedQuestions = {
    technical: questions.filter((q) => q.question_type === "technical"),
    coding: questions.filter((q) => q.question_type === "coding"),
    behavioral: questions.filter((q) => q.question_type === "behavioral"),
  };

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Navbar />

      {generating && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 flex items-center justify-center">
          <div className="text-center space-y-4">
            <Loader2 className="h-12 w-12 animate-spin text-primary mx-auto" />
            <h2 className="text-2xl font-semibold">Generating Questions</h2>
            <p className="text-muted-foreground animate-pulse">
              This can take 2-5 minutes depending on your Ollama hardware...
            </p>
          </div>
        </div>
      )}

      <div className="flex-1 px-4 pt-24 pb-16">
        <div className="container mx-auto max-w-4xl">
          {/* Progress Steps */}
          <div className="flex items-center justify-center gap-4 mb-8">
            {[
              { key: "upload", label: "Upload JD" },
              { key: "questions", label: "Select Questions" },
              { key: "link", label: "Share Link" },
            ].map((s, i) => (
              <div key={s.key} className="flex items-center gap-2">
                <div className={`h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold ${step === s.key ? "bg-primary text-primary-foreground" :
                  (step === "questions" && i === 0) || (step === "link" && i <= 1) ? "bg-success text-success-foreground" :
                    "bg-secondary text-muted-foreground"
                  }`}>
                  {(step === "questions" && i === 0) || (step === "link" && i <= 1)
                    ? <CheckCircle2 className="h-4 w-4" />
                    : i + 1}
                </div>
                <span className={`text-sm font-medium ${step === s.key ? "text-foreground" : "text-muted-foreground"}`}>{s.label}</span>
                {i < 2 && <ArrowRight className="h-4 w-4 text-muted-foreground" />}
              </div>
            ))}
          </div>

          {/* Step 1: Upload JD */}
          {step === "upload" && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="max-w-2xl mx-auto">
              <div className="card-elevated rounded-2xl border border-border/50 p-8">
                <div className="h-16 w-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-6 glow-effect">
                  <Brain className="h-8 w-8 text-primary" />
                </div>
                <h2 className="text-2xl font-bold mb-2 text-center">Create Interview</h2>
                {/* Flow Selection Toggle */}
                <div className="flex p-1 bg-secondary rounded-xl mb-8 max-w-lg mx-auto overflow-hidden">
                  <button
                    onClick={() => {
                      setQuestionSource("hybrid");
                      setQuestions([]);
                    }}
                    className={`flex-1 py-1.5 px-2 text-[10px] font-semibold rounded-lg transition-all whitespace-nowrap ${
                      questionSource === "hybrid" 
                        ? "bg-background text-primary shadow-sm" 
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Smart JD + Custom Coding
                  </button>
                  <button
                    onClick={() => {
                      setQuestionSource("jd_only");
                      setQuestions([]);
                    }}
                    className={`flex-1 py-1.5 px-2 text-[10px] font-semibold rounded-lg transition-all whitespace-nowrap ${
                      questionSource === "jd_only" 
                        ? "bg-background text-primary shadow-sm" 
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    JD Only
                  </button>
                  <button
                    onClick={() => {
                      setQuestionSource("coding_only");
                      setQuestions([]);
                    }}
                    className={`flex-1 py-1.5 px-2 text-[10px] font-semibold rounded-lg transition-all whitespace-nowrap ${
                      questionSource === "coding_only" 
                        ? "bg-background text-primary shadow-sm" 
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Coding Only
                  </button>
                </div>

                {/* JD Input Section */}
                {questionSource !== "coding_only" && (
                  <>
                    <p className="text-sm text-muted-foreground mb-8 text-center">Upload a job description to auto-generate technical & behavioral questions</p>

                    <div className="mb-6">
                      <label className="text-sm font-medium mb-2 block">Upload Job Description</label>
                      <div className="relative">
                        <input
                          type="file"
                          accept=".pdf,.docx,.txt"
                          onChange={handleFileUpload}
                          className="hidden"
                          id="jd-upload"
                        />
                        <label
                          htmlFor="jd-upload"
                          className="flex items-center justify-center gap-3 w-full h-32 rounded-xl border-2 border-dashed border-border/50 bg-secondary/30 hover:bg-secondary/50 transition-colors cursor-pointer"
                        >
                          {parsing ? (
                            <div className="flex items-center gap-2 text-muted-foreground">
                              <Loader2 className="h-5 w-5 animate-spin" />
                              <span className="text-sm">Parsing file...</span>
                            </div>
                          ) : file ? (
                            <div className="flex items-center gap-2 text-foreground">
                              <FileText className="h-5 w-5 text-primary" />
                              <span className="text-sm font-medium">{file.name}</span>
                              <button onClick={(e) => { e.preventDefault(); setFile(null); setJdText(""); }}>
                                <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                              </button>
                            </div>
                          ) : (
                            <div className="text-center">
                              <Upload className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
                              <span className="text-sm text-muted-foreground">Drop PDF, DOCX, or TXT file here</span>
                            </div>
                          )}
                        </label>
                      </div>
                    </div>

                    {showPreview && previewText && (
                      <div className="mb-6">
                        <label className="text-sm font-medium mb-2 block">Extracted Text Preview</label>
                        <div className="w-full rounded-xl bg-secondary/50 border border-border/50 px-4 py-3 text-sm text-muted-foreground max-h-48 overflow-y-auto whitespace-pre-wrap mb-3">
                          {previewText}
                        </div>
                        <div className="flex gap-2">
                          <Button variant="hero" size="sm" onClick={() => { setJdText(previewText); setShowPreview(false); }}>
                            <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Use This Text
                          </Button>
                          <Button variant="secondary" size="sm" onClick={() => { setShowPreview(false); setPreviewText(""); setFile(null); }}>
                            <X className="h-3.5 w-3.5 mr-1" /> Discard
                          </Button>
                        </div>
                      </div>
                    )}

                    <div className="mb-6">
                      <label className="text-sm font-medium mb-2 block">Or Paste Job Description</label>
                      <textarea
                        value={jdText}
                        onChange={(e) => setJdText(e.target.value)}
                        placeholder="Paste the full job description here..."
                        rows={6}
                        className="w-full rounded-xl bg-secondary border border-border/50 px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50 resize-none"
                      />
                    </div>
                  </>
                )}

                {/* Hybrid Feedback */}
                {questionSource === "hybrid" && (
                  <div className="mb-6 p-4 rounded-xl bg-primary/5 border border-primary/20 animate-in fade-in slide-in-from-top-2">
                    <div className="flex gap-3">
                      <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                        <Brain className="h-5 w-5 text-primary" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-primary">Hybrid Mode Enabled (Recommended)</p>
                        <p className="text-[10px] text-muted-foreground leading-relaxed">AI will generate technical + behavioral questions from JD, while using your custom uploaded coding problems.</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Coding Section */}
                {questionSource !== "jd_only" && (
                  <div className="mb-8">
                     {questionSource === "coding_only" && (
                        <p className="text-sm text-muted-foreground mb-8 text-center">Upload specific coding problems and test cases for this interview</p>
                     )}
                    
                    <div className="p-6 rounded-2xl border-2 border-dashed border-accent/20 bg-accent/5">
                      <div className="flex items-center justify-center mb-4">
                        <div className="h-10 w-10 rounded-xl bg-accent/10 flex items-center justify-center">
                          <Code2 className="h-5 w-5 text-accent" />
                        </div>
                      </div>
                      <h3 className="text-center font-semibold mb-1 text-sm">Upload Coding Problems</h3>
                      <p className="text-[10px] text-muted-foreground text-center mb-4">PDF, DOCX, or TXT containing problem descriptions and test cases</p>

                      {questions.filter(q => q.question_type === "coding").length > 0 && (
                        <div className="mb-4 space-y-2">
                          <p className="text-[10px] font-bold text-accent uppercase tracking-wider">Uploaded Questions ({questions.filter(q => q.question_type === "coding").length})</p>
                          <div className="max-h-32 overflow-y-auto pr-1 space-y-1">
                            {questions.filter(q => q.question_type === "coding").map((q, idx) => (
                              <div key={idx} className="flex items-center justify-between bg-background px-3 py-2 rounded-lg border border-accent/10 group animate-in fade-in slide-in-from-bottom-1">
                                <div className="flex items-center gap-2 min-w-0">
                                  <div className="h-1.5 w-1.5 rounded-full bg-accent shrink-0" />
                                  <span className="text-[11px] font-medium truncate">{q.question_text || q.title}</span>
                                </div>
                                <button 
                                  onClick={(e) => { e.preventDefault(); setQuestions(qs => qs.filter(item => item.id !== q.id)); }}
                                  className="text-muted-foreground hover:text-destructive transition-colors p-1"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <label className="flex items-center justify-center w-full h-10 rounded-lg bg-accent text-accent-foreground hover:bg-accent/90 cursor-pointer transition-all text-xs font-medium gap-2 shadow-sm">
                        <Upload className="h-3.5 w-3.5" />
                        {questions.filter(q => q.question_type === "coding").length > 0 ? "Add More Problems" : "Select Problems File"}
                        <input type="file" className="hidden" accept=".pdf,.docx,.txt" onChange={handleUploadCodingQuestions} />
                      </label>
                    </div>
                  </div>
                )}

                <div className="space-y-3">
                  <Button 
                    variant="hero" 
                    className={`w-full h-12 ${questionSource === "coding_only" ? "bg-accent hover:bg-accent/90" : ""}`} 
                    onClick={handleGenerateQuestions} 
                    disabled={generating || (questionSource !== "coding_only" && !jdText.trim())}
                  >
                    {generating ? (
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    ) : questionSource === "coding_only" ? (
                      <CheckCircle2 className="h-4 w-4 mr-2" />
                    ) : (
                      <Brain className="h-4 w-4 mr-2" />
                    )}
                    
                    {generating 
                      ? "Generating Assessment..." 
                      : questionSource === "coding_only" 
                        ? `Proceed with ${questions.length} Question${questions.length !== 1 ? 's' : ''}`
                        : questionSource === "hybrid" 
                          ? "Generate Hybrid Assessment" 
                          : "Generate Assessment from JD"
                    }
                  </Button>
                </div>
              </div>
            </motion.div>
          )}

          {/* Step 2: Select Questions */}
          {step === "questions" && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h2 className="text-xl font-bold">Select Interview Questions</h2>
                  <p className="text-sm text-muted-foreground mt-1">{selectedCount} of {questions.length} questions selected</p>
                </div>
                <Button variant="hero" onClick={handleGenerateLink} disabled={generatingLink || selectedCount === 0}>
                  {generatingLink ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <LinkIcon className="h-4 w-4 mr-2" />}
                  Generate Link ({selectedCount})
                </Button>
              </div>

              <div className="space-y-6">
                {(["technical", "coding", "behavioral"] as const).map((type) => {
                  const qs = groupedQuestions[type];
                  if (!qs.length) return null;
                  const Icon = typeIcons[type];
                  const allSelected = qs.every((q: any) => q.selected);
                  return (
                    <div key={type} className="card-elevated rounded-xl border border-border/50 overflow-hidden">
                      <div className="flex items-center justify-between px-5 py-4 border-b border-border/50">
                        <div className="flex items-center gap-3">
                          <div className={`h-8 w-8 rounded-lg flex items-center justify-center ${typeColors[type]}`}>
                            <Icon className="h-4 w-4" />
                          </div>
                          <div>
                            <h3 className="text-sm font-semibold capitalize">{type} Questions</h3>
                            <span className="text-xs text-muted-foreground">{qs.filter((q: any) => q.selected).length}/{qs.length} selected</span>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-xs"
                          onClick={() => allSelected ? deselectAll(type) : selectAll(type)}
                        >
                          {allSelected ? "Deselect All" : "Select All"}
                        </Button>
                      </div>
                      <div className="divide-y divide-border/30">
                        {qs.map((q: any) => (
                          <div
                            key={q.id}
                            className={`flex items-start gap-3 px-5 py-4 cursor-pointer transition-colors hover:bg-secondary/30 ${q.selected ? "bg-primary/5" : ""}`}
                            onClick={() => toggleQuestion(q.id)}
                          >
                            <div className={`mt-0.5 h-5 w-5 rounded border flex items-center justify-center flex-shrink-0 transition-colors ${q.selected ? "bg-primary border-primary" : "border-border"
                              }`}>
                              {q.selected && <Check className="h-3 w-3 text-primary-foreground" />}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-sm text-foreground leading-relaxed">{q.question_text}</p>
                                {type === "coding" && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 w-6 p-0"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setExpandedQuestion(expandedQuestion === q.id ? null : q.id);
                                    }}
                                  >
                                    <FileText className="h-4 w-4" />
                                  </Button>
                                )}
                              </div>
                              <span className={`text-xs font-medium capitalize mt-1 inline-block ${difficultyColors[q.difficulty]}`}>
                                {q.difficulty}
                              </span>
                              {expandedQuestion === q.id && q.description && (
                                <motion.div
                                  initial={{ height: 0, opacity: 0 }}
                                  animate={{ height: "auto", opacity: 1 }}
                                  className="mt-3 p-3 rounded-lg bg-secondary/50 text-xs space-y-2 border border-border/30"
                                >
                                  <p className="font-semibold text-accent">Problem Description:</p>
                                  <p className="text-muted-foreground whitespace-pre-wrap">{q.description}</p>
                                  {q.constraints && (
                                    <>
                                      <p className="font-semibold text-accent mt-2">Constraints:</p>
                                      <p className="text-muted-foreground">{q.constraints}</p>
                                    </>
                                  )}
                                </motion.div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}

          {/* Step 3: Link Generated */}
          {step === "link" && (
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="max-w-lg mx-auto">
              <div className="card-elevated rounded-2xl border border-border/50 p-8 text-center">
                <div className="h-16 w-16 rounded-2xl bg-success/10 flex items-center justify-center mx-auto mb-6">
                  <CheckCircle2 className="h-8 w-8 text-success" />
                </div>
                <h2 className="text-2xl font-bold mb-2">Interview Link Ready!</h2>
                <p className="text-sm text-muted-foreground mb-6">{selectedCount} questions selected across Technical, Coding & Behavioral rounds</p>

                <div className="bg-secondary/50 rounded-lg p-4 mb-6">
                  <p className="text-xs text-muted-foreground mb-2">Share this link with your candidate:</p>
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={generatedLink}
                      className="flex-1 h-9 rounded-md bg-background border border-border/50 px-3 text-xs text-foreground font-mono truncate"
                    />
                    <Button variant="hero" size="sm" onClick={handleCopy}>
                      {copied ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    </Button>
                  </div>
                </div>

                <div className="flex gap-2">
                  <Button variant="secondary" className="flex-1" onClick={handleReset}>
                    Create Another
                  </Button>
                  <Button variant="hero" className="flex-1" onClick={() => navigate("/dashboard")}>
                    <ArrowRight className="h-4 w-4 mr-1" /> Dashboard
                  </Button>
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}
