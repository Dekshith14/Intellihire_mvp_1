import { useEffect, useState } from "react";
import { Navbar } from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { motion } from "framer-motion";
import {
  Users, Clock, CheckCircle2, AlertTriangle, Plus, Search, Filter,
  MoreVertical, Play, Eye, Loader2,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { getInterviews } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";

const statusStyles: Record<string, string> = {
  completed: "bg-success/10 text-success",
  in_progress: "bg-primary/10 text-primary",
  pending: "bg-warning/10 text-warning",
  flagged: "bg-destructive/10 text-destructive",
  scheduled: "bg-warning/10 text-warning",
};

export default function Dashboard() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [interviews, setInterviews] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (!authLoading && !user) navigate("/auth");
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (user) {
      loadInterviews();
    }
  }, [user]);

  const loadInterviews = async () => {
    try {
      const data = await getInterviews();
      setInterviews(data || []);
    } catch (err: any) {
      toast({ title: "Error loading interviews", description: err.message, variant: "destructive" });
    }
    setLoading(false);
  };

  const filteredInterviews = interviews.filter(
    (i) =>
      i.candidate_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      i.job_role?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const stats = [
    { label: "Total Interviews", value: interviews.length, icon: Users, change: "" },
    { label: "Pending", value: interviews.filter((i) => i.status === "pending").length, icon: Clock, change: "" },
    { label: "In Progress", value: interviews.filter((i) => i.status === "in_progress").length, icon: Clock, change: "" },
    { label: "Completed", value: interviews.filter((i) => i.status === "completed").length, icon: CheckCircle2, change: "" },
  ];

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <div className="container mx-auto px-4 pt-24 pb-16">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
          className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-2xl font-bold">Recruiter Dashboard</h1>
            <p className="text-sm text-muted-foreground mt-1">Manage interviews and review candidate performance</p>
          </div>
          <Link to="/interview">
            <Button variant="hero" size="sm"><Plus className="h-4 w-4 mr-1" /> New Interview</Button>
          </Link>
        </motion.div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          {stats.map((s, i) => (
            <motion.div key={s.label} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }} className="card-elevated rounded-xl border border-border/50 p-5">
              <div className="flex items-center justify-between mb-3">
                <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center">
                  <s.icon className="h-4 w-4 text-primary" />
                </div>
              </div>
              <div className="text-2xl font-bold">{s.value}</div>
              <div className="text-xs text-muted-foreground mt-1">{s.label}</div>
            </motion.div>
          ))}
        </div>

        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}
          className="card-elevated rounded-xl border border-border/50">
          <div className="flex items-center justify-between p-4 border-b border-border/50">
            <h2 className="font-semibold">Recent Interviews</h2>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <input
                  placeholder="Search..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-8 rounded-md bg-secondary border border-border/50 pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50 w-48"
                />
              </div>
              <Button variant="ghost" size="icon" className="h-8 w-8"><Filter className="h-3.5 w-3.5" /></Button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border/30">
                  <th className="text-left text-xs font-medium text-muted-foreground px-4 py-3">Candidate</th>
                  <th className="text-left text-xs font-medium text-muted-foreground px-4 py-3">Role</th>
                  <th className="text-left text-xs font-medium text-muted-foreground px-4 py-3">Status</th>
                  <th className="text-left text-xs font-medium text-muted-foreground px-4 py-3">Score</th>
                  <th className="text-left text-xs font-medium text-muted-foreground px-4 py-3">Round</th>
                  <th className="text-left text-xs font-medium text-muted-foreground px-4 py-3">Date</th>
                  <th className="text-right text-xs font-medium text-muted-foreground px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredInterviews.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-12 text-muted-foreground text-sm">
                      {interviews.length === 0 ? "No interviews yet. Start your first one!" : "No matching interviews."}
                    </td>
                  </tr>
                ) : (
                  filteredInterviews.map((interview) => (
                    <tr key={interview.id} className="border-b border-border/20 hover:bg-secondary/30 transition-colors">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center text-xs font-semibold text-primary">
                            {(interview.candidate_name || "?").split(" ").map((n: string) => n[0]).join("").substring(0, 2)}
                          </div>
                          <span className="text-sm font-medium">{interview.candidate_name || "Unknown"}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm text-muted-foreground">{interview.job_role}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${statusStyles[interview.status] || ""}`}>
                          {interview.status?.replace("_", " ")}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {interview.overall_score ? (
                          <span className={`text-sm font-semibold ${interview.overall_score >= 80 ? "text-success" : interview.overall_score >= 60 ? "text-warning" : "text-destructive"}`}>
                            {interview.overall_score}%
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-muted-foreground capitalize">{interview.current_round}</td>
                      <td className="px-4 py-3 text-sm text-muted-foreground">{new Date(interview.created_at).toLocaleDateString()}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {interview.status === "completed" || interview.status === "flagged" ? (
                            <Link to={`/results?id=${interview.id}`}>
                              <Button variant="ghost" size="icon" className="h-7 w-7" title="View Results"><Eye className="h-3.5 w-3.5" /></Button>
                            </Link>
                          ) : interview.status === "in_progress" ? (
                            <Link to={`/results?id=${interview.id}`}>
                              <Button variant="ghost" size="icon" className="h-7 w-7" title="View Results"><Eye className="h-3.5 w-3.5" /></Button>
                            </Link>
                          ) : (
                            <Link to={`/results?id=${interview.id}`}>
                              <Button variant="ghost" size="icon" className="h-7 w-7" title="View Results"><Eye className="h-3.5 w-3.5" /></Button>
                            </Link>
                          )}
                          <Button variant="ghost" size="icon" className="h-7 w-7"><MoreVertical className="h-3.5 w-3.5" /></Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
