/**
 * useAuth.tsx — Local-backend JWT auth hook.
 *
 * Drop-in replacement for the Supabase-based hook.
 * The auth object shape (user.id, user.email, user.user_metadata.full_name)
 * is identical so every consumer in Dashboard, Interview, etc. works unchanged.
 */
import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { supabase } from "@/integrations/backend/client";

interface LocalUser {
  id: string;
  email: string;
  full_name?: string;
  user_metadata: { full_name?: string };
}

interface LocalSession {
  access_token: string;
  user: LocalUser;
}

interface AuthContextType {
  user: LocalUser | null;
  session: LocalSession | null;
  loading: boolean;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: any }>;
  signIn: (email: string, password: string) => Promise<{ error: any }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<LocalUser | null>(null);
  const [session, setSession] = useState<LocalSession | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Subscribe to auth state changes (shim replays current session immediately)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, sess) => {
      setSession(sess as LocalSession | null);
      setUser((sess as LocalSession | null)?.user ?? null);
      setLoading(false);
    });

    // Also check stored session on mount
    supabase.auth.getSession().then(({ data: { session: sess } }) => {
      if (sess) {
        setSession(sess as LocalSession);
        setUser((sess as LocalSession).user);
      }
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const signUp = async (email: string, password: string, fullName: string) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    });
    return { error };
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setSession(null);
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    return {
      user: null,
      session: null,
      loading: true,
      signUp: async () => ({ error: new Error("Not in AuthProvider") }),
      signIn: async () => ({ error: new Error("Not in AuthProvider") }),
      signOut: async () => { },
    } as AuthContextType;
  }
  return context;
}
