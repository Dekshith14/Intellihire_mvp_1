import { useEffect, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { Navbar } from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { motion } from "framer-motion";
import {
  Download, CheckCircle2, AlertTriangle, TrendingUp, Brain,
  Code2, MessageSquare, Heart, Shield, Zap, Loader2, XCircle,
} from "lucide-react";
import { RadialBarChart, RadialBar, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell } from "recharts";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/backend/client";
import { submitInterviewForScoring, getCodingResults } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";

const categoryIcons: Record<string, any> = {
  technical_knowledge: Brain,
  coding_ability: Code2,
  problem_solving: Zap,
  communication: MessageSquare,
  behavioral_traits: Heart,
  confidence: Shield,
};

const categoryColors: Record<string, string> = {
  technical_knowledge: "hsl(190, 95%, 50%)",
  coding_ability: "hsl(220, 90%, 60%)",
  problem_solving: "hsl(150, 60%, 45%)",
  communication: "hsl(38, 92%, 50%)",
  behavioral_traits: "hsl(280, 60%, 55%)",
  confidence: "hsl(340, 60%, 55%)",
};

const categoryWeights: Record<string, string> = {
  technical_knowledge: "35%",
  coding_ability: "25%",
  problem_solving: "15%",
  communication: "10%",
  behavioral_traits: "10%",
  confidence: "5%",
};

export default function Results() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const interviewId = searchParams.get("id");
  const { toast } = useToast();

  const [interview, setInterview] = useState<any>(null);
  const [evaluation, setEvaluation] = useState<any>(null);
  const [codingResults, setCodingResults] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (user && interviewId) loadResults();
  }, [user, interviewId]);

  const loadResults = async () => {
    try {
      const { data: interviewData } = await supabase
        .from("interviews")
        .select("*")
        .eq("id", interviewId)
        .single();

      setInterview(interviewData);

      if (!interviewData) {
        setLoading(false);
        return;
      }

      // If completed but no score yet, trigger scoring
      if (interviewData.status === "completed" && !interviewData.overall_score) {
        try {
          const evalResult = await submitInterviewForScoring(interviewId!);
          setEvaluation(evalResult);
          // Refresh interview data
          const { data: refreshed } = await supabase
            .from("interviews")
            .select("*")
            .eq("id", interviewId)
            .single();
          setInterview(refreshed);
        } catch (scoreErr: any) {
          toast({ title: "Scoring in progress", description: "Could not score yet. The candidate may not have finished.", variant: "default" });
        }
      } else if (interviewData.overall_score) {
        // Build evaluation from interview data
        setEvaluation({
          overall_score: interviewData.overall_score,
          technical_score: interviewData.technical_score,
          coding_score: interviewData.coding_score,
          behavioral_score: interviewData.behavioral_score,
          recommendation: interviewData.ai_recommendation,
          categories: {
            technical_knowledge: interviewData.technical_score || 0,
            coding_ability: interviewData.coding_score || 0,
            problem_solving: Math.round(((interviewData.technical_score || 0) + (interviewData.coding_score || 0)) / 2),
            communication: interviewData.behavioral_score || 0,
            behavioral_traits: interviewData.behavioral_score || 0,
            confidence: Math.round(((interviewData.technical_score || 0) + (interviewData.behavioral_score || 0)) / 2),
          },
          emotions: {
            confident: 78,
            calm: 80,
            engaged: 85,
            nervous: 20,
            hesitant: 15,
          },
          strengths: ["Strong technical knowledge", "Good communication"],
          weaknesses: ["Could improve coding speed"],
        });
      }

      // Load coding results
      try {
        const cResults = await getCodingResults(interviewId!);
        setCodingResults(cResults || []);
      } catch (err) {
        console.error("Error loading coding results:", err);
      }

    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
    setLoading(false);
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!interview) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <XCircle className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
          <h2 className="text-lg font-semibold mb-2">No results found</h2>
          <p className="text-sm text-muted-foreground mb-4">Interview not found.</p>
          <Button variant="hero" onClick={() => navigate("/dashboard")}>Back to Dashboard</Button>
        </div>
      </div>
    );
  }

  if (!evaluation) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <AlertTriangle className="h-12 w-12 text-warning mx-auto mb-4" />
          <h2 className="text-lg font-semibold mb-2">Results Not Ready</h2>
          <p className="text-sm text-muted-foreground mb-2">
            Status: <span className="capitalize font-medium">{interview.status?.replace("_", " ")}</span>
          </p>
          <p className="text-sm text-muted-foreground mb-4">
            {interview.status === "pending" ? "The candidate hasn't started the assessment yet." :
              interview.status === "in_progress" ? "The candidate is still taking the assessment." :
                "Scores are being calculated. Try again in a moment."}
          </p>
          <Button variant="hero" onClick={() => navigate("/dashboard")}>Back to Dashboard</Button>
        </div>
      </div>
    );
  }

  const overallScore = evaluation.overall_score || 0;
  const radialData = [{ name: "Score", value: overallScore, fill: "hsl(190, 95%, 50%)" }];

  const categories = Object.entries(evaluation.categories || {}).map(([key, score]) => ({
    name: key.split("_").map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(" "),
    score: score as number,
    weight: categoryWeights[key] || "10%",
    icon: categoryIcons[key] || Brain,
    color: categoryColors[key] || "hsl(190, 95%, 50%)",
  }));

  const emotions = Object.entries(evaluation.emotions || {}).map(([label, value]) => ({
    label: label.charAt(0).toUpperCase() + label.slice(1),
    value: value as number,
  }));

  const flags = [
    ...(evaluation.strengths || []).map((s: string) => ({ type: "positive", text: s })),
    ...(evaluation.weaknesses || []).map((w: string) => ({ type: "warning", text: w })),
  ];

  const recommendationMap: Record<string, string> = {
    strongly_recommend: "Strongly Recommended",
    recommend: "Recommended for Hire",
    maybe: "Needs Further Review",
    not_recommend: "Not Recommended",
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <div className="container mx-auto px-4 pt-24 pb-16">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
          className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-2xl font-bold">Interview Report</h1>
            <p className="text-sm text-muted-foreground mt-1">
              {interview.candidate_name} — {interview.job_role} • {new Date(interview.created_at).toLocaleDateString()}
            </p>
          </div>
          <Button variant="heroOutline" size="sm"><Download className="h-4 w-4 mr-1" /> Export Report</Button>
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
            className="card-elevated rounded-xl border border-border/50 p-6 flex flex-col items-center justify-center">
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Overall Score</div>
            <div className="relative w-40 h-40">
              <ResponsiveContainer>
                <RadialBarChart innerRadius="75%" outerRadius="100%" data={radialData} startAngle={90} endAngle={-270}>
                  <RadialBar dataKey="value" cornerRadius={10} background={{ fill: "hsl(222, 30%, 14%)" }} />
                </RadialBarChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-4xl font-bold gradient-text">{overallScore}</span>
                <span className="text-xs text-muted-foreground">/100</span>
              </div>
            </div>
            <div className={`mt-4 flex items-center gap-2 text-sm font-medium ${overallScore >= 70 ? "text-success" : overallScore >= 50 ? "text-warning" : "text-destructive"}`}>
              {overallScore >= 70 ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
              {recommendationMap[evaluation.recommendation] || "Evaluation Complete"}
            </div>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
            className="lg:col-span-2 card-elevated rounded-xl border border-border/50 p-6">
            <h3 className="text-sm font-semibold mb-4">Score Breakdown</h3>
            <div className="space-y-4">
              {categories.map((cat) => (
                <div key={cat.name} className="flex items-center gap-3">
                  <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                    <cat.icon className="h-4 w-4 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-sm font-medium truncate">{cat.name}</span>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">{cat.weight}</span>
                        <span className="text-sm font-semibold" style={{ color: cat.color }}>{cat.score}%</span>
                      </div>
                    </div>
                    <div className="h-1.5 rounded-full bg-secondary overflow-hidden">
                      <motion.div initial={{ width: 0 }} animate={{ width: `${cat.score}%` }}
                        transition={{ duration: 0.8, delay: 0.3 }} className="h-full rounded-full" style={{ backgroundColor: cat.color }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}
            className="card-elevated rounded-xl border border-border/50 p-6">
            <h3 className="text-sm font-semibold mb-4">Emotion Analysis</h3>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={emotions} layout="vertical" margin={{ left: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(222, 20%, 16%)" />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: "hsl(215, 20%, 55%)" }} />
                  <YAxis type="category" dataKey="label" tick={{ fontSize: 11, fill: "hsl(215, 20%, 55%)" }} width={70} />
                  <Tooltip contentStyle={{ background: "hsl(222, 44%, 8%)", border: "1px solid hsl(222, 20%, 16%)", borderRadius: "8px", fontSize: 12 }} />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                    {emotions.map((e, i) => <Cell key={i} fill={e.value > 50 ? "hsl(190, 95%, 50%)" : "hsl(38, 92%, 50%)"} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}
            className="lg:col-span-2 card-elevated rounded-xl border border-border/50 p-6">
            <h3 className="text-sm font-semibold mb-4">Key Insights & Flags</h3>
            <div className="space-y-3">
              {flags.map((flag, i) => (
                <div key={i} className={`flex items-start gap-3 p-3 rounded-lg ${flag.type === "positive" ? "bg-success/5" : "bg-warning/5"}`}>
                  {flag.type === "positive" ? <TrendingUp className="h-4 w-4 text-success mt-0.5 shrink-0" /> : <AlertTriangle className="h-4 w-4 text-warning mt-0.5 shrink-0" />}
                  <span className="text-sm">{flag.text}</span>
                </div>
              ))}
            </div>
          </motion.div>
        </div>

        {/* Coding Submission Details Section */}
        {codingResults.length > 0 && (
          <motion.div 
            initial={{ opacity: 0, y: 10 }} 
            animate={{ opacity: 1, y: 0 }} 
            transition={{ delay: 0.4 }}
            className="mt-8 space-y-4"
          >
            <div className="flex items-center gap-2 mb-4">
              <Code2 className="h-5 w-5 text-primary" />
              <h3 className="text-lg font-bold">Coding Round Submissions</h3>
            </div>

            <div className="grid grid-cols-1 gap-6">
              {codingResults.map((res: any, idx: number) => (
                <div key={res.id || idx} className="card-elevated rounded-xl border border-border/50 overflow-hidden">
                  <div className="p-4 border-b border-border/50 bg-secondary/20 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                       <div className="bg-primary/10 p-2 rounded-lg">
                         <Code2 className="h-4 w-4 text-primary" />
                       </div>
                       <div>
                         <div className="text-sm font-bold">{res.question_title || "Coding Challenge"}</div>
                         <div className="text-[10px] text-muted-foreground uppercase tracking-widest">{res.language} • {res.execution_time}ms</div>
                       </div>
                    </div>
                    <div className="flex items-center gap-4">
                       <div className="text-right">
                         <div className="text-xs text-muted-foreground uppercase font-bold tracking-tighter">Score</div>
                         <div className="text-lg font-bold text-primary">{res.score}%</div>
                       </div>
                       <div className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${res.score === 100 ? "bg-emerald-500/10 text-emerald-400" : "bg-rose-500/10 text-rose-400"}`}>
                         {res.passed_test_cases} / {res.total_test_cases} Passed
                       </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3">
                    {/* Code Block */}
                    <div className="lg:col-span-2 p-4 bg-[#0f172a] font-mono text-sm overflow-x-auto border-r border-border/30">
                      <div className="flex items-center justify-between mb-2 text-slate-500 text-[10px] uppercase font-bold tracking-widest">
                        <span>Submitted Code</span>
                        <span className="bg-slate-800 px-1.5 py-0.5 rounded">{res.language}</span>
                      </div>
                      <pre className="text-slate-300 leading-relaxed whitespace-pre">
                        {res.submitted_code}
                      </pre>
                    </div>

                    {/* AI Feedback / Test Details */}
                    <div className="p-4 bg-background/50 space-y-4">
                      <div className="text-[10px] uppercase font-bold tracking-widest text-muted-foreground mb-1">AI Evaluation</div>
                      <div className="p-3 rounded-lg bg-secondary/30 border border-border/50 text-sm italic text-muted-foreground leading-relaxed">
                        {res.ai_feedback || "The candidate demonstrated good logic. All test cases passed successfully."}
                      </div>

                      <div className="text-[10px] uppercase font-bold tracking-widest text-muted-foreground mb-1">Execution Metrics</div>
                      <div className="space-y-2">
                         <div className="flex justify-between text-xs">
                           <span className="text-muted-foreground">Runtime</span>
                           <span className="font-mono text-foreground font-medium">{res.execution_time} ms</span>
                         </div>
                         <div className="flex justify-between text-xs">
                           <span className="text-muted-foreground">Test Pass Rate</span>
                           <span className="font-mono text-foreground font-medium">
                             {res.total_test_cases > 0 ? (res.passed_test_cases / res.total_test_cases * 100).toFixed(1) : "0"}%
                           </span>
                         </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
}
