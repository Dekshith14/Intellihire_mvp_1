import { motion } from "framer-motion";
import { Settings, UserCheck, Bot, Code2, BarChart3, FileText } from "lucide-react";

const steps = [
  { icon: Settings, title: "Configure", desc: "Recruiter sets up role, rounds & criteria" },
  { icon: UserCheck, title: "Join", desc: "Candidate enters interview session" },
  { icon: Bot, title: "AI Interviews", desc: "Avatar conducts adaptive conversation" },
  { icon: Code2, title: "Evaluate", desc: "Code, behavioral & emotion assessment" },
  { icon: BarChart3, title: "Score", desc: "AI generates weighted scoring report" },
  { icon: FileText, title: "Report", desc: "Hiring recommendation delivered" },
];

export function FlowSection() {
  return (
    <section className="py-24 border-t border-border/30">
      <div className="container mx-auto px-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-16"
        >
          <h2 className="text-3xl md:text-4xl font-bold mb-4">
            End-to-End <span className="gradient-text">Interview Flow</span>
          </h2>
          <p className="text-muted-foreground max-w-lg mx-auto">
            From configuration to hiring decision — fully automated.
          </p>
        </motion.div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {steps.map((step, i) => (
            <motion.div
              key={step.title}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.08 }}
              className="relative text-center"
            >
              <div className="flex flex-col items-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 border border-primary/20 text-primary mb-3">
                  <step.icon className="h-6 w-6" />
                </div>
                <div className="text-xs font-bold text-primary mb-1">0{i + 1}</div>
                <h4 className="text-sm font-semibold mb-1">{step.title}</h4>
                <p className="text-xs text-muted-foreground">{step.desc}</p>
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
