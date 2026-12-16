import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  CheckCircle2,
  Layers,
  Lock,
  Mail,
  Moon,
  Sun,
} from "lucide-react";
import { toast } from "sonner";
import { BrandLogo } from "@/components/layout/BrandLogo";
import defaultAsmLogo from "@/assets/asm-logo.jpg";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import { loginSchema, resetPasswordRequestSchema } from "@/lib/validations";
import { useAuthStore } from "@/stores/authStore";
import { useThemeStore } from "@/stores/themeStore";
import type { z } from "zod";

type LoginForm = z.infer<typeof loginSchema>;
type ResetForm = z.infer<typeof resetPasswordRequestSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const { signIn, authError } = useAuthStore();
  const { theme, toggleTheme } = useThemeStore();
  const [resetMode, setResetMode] = useState(false);

  const loginForm = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const resetForm = useForm<ResetForm>({
    resolver: zodResolver(resetPasswordRequestSchema),
    defaultValues: { email: "" },
  });

  const onLogin = async (values: LoginForm) => {
    if (!isSupabaseConfigured) {
      toast.error("Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env first.");
      return;
    }
    try {
      await signIn(values.email, values.password);
      const profile = useAuthStore.getState().profile;
      if (profile?.role === "owner") {
        navigate("/owner", { replace: true });
      } else if (profile?.role === "manager") {
        navigate("/manager", { replace: true });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Authentication failed");
    }
  };

  const onResetPassword = async (values: ResetForm) => {
    if (!isSupabaseConfigured) {
      toast.error("Supabase environment variables are not configured yet.");
      return;
    }
    const { error } = await supabase.auth.resetPasswordForEmail(values.email.trim().toLowerCase(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Password reset link sent to your email.");
    setResetMode(false);
  };

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Left Jet Black Architectural Showcase */}
      <aside className="relative hidden w-[46%] flex-col justify-between overflow-hidden bg-obsidian-950 p-10 text-zinc-100 lg:flex">
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            background:
              "radial-gradient(circle at 20% 20%, rgba(10, 27, 255, 0.35), transparent 55%)",
          }}
        />
        <div className="relative z-10">
          <BrandLogo inverse size="lg" />
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-cobalt-400/35 bg-cobalt-600/20 px-3 py-1 text-[11px] font-medium text-blue-200">
            <Layers className="h-3.5 w-3.5 text-cobalt-400" />
            Executive Operations & Financial Control
          </div>
          <h1 className="text-4xl font-bold leading-tight tracking-tight text-white">
            Crafting Spaces.{" "}
            <span className="text-cobalt-400">Orchestrating Every Detail.</span>
          </h1>
          <p className="text-sm leading-relaxed text-zinc-400">
            Unified command center for ASM INTERIORS customer orders, real-time site progression,
            employee salary accounts, and automated lender accounting.
          </p>

          <div className="space-y-3 pt-2">
            {[
              "Real-time project tracking from Measurement to Final Finishing",
              "Role-based Owner & Manager access backed by PostgreSQL RLS",
              "Atomic Company Accounts & Lender ledger synchronization",
            ].map((point) => (
              <div key={point} className="flex items-center gap-2.5 text-xs text-zinc-300">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-cobalt-400" />
                <span>{point}</span>
              </div>
            ))}
          </div>
        </div>

        <p className="relative z-10 text-xs text-zinc-500">
          © {new Date().getFullYear()} ASM INTERIORS • Business Management System
        </p>
      </aside>

      {/* Right Authentication Workspace */}
      <div className="flex flex-1 flex-col justify-between p-6 sm:p-10">
        <div className="flex items-center justify-between">
          <div className="lg:hidden">
            <BrandLogo />
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="rounded-full"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        <div className="mx-auto w-full max-w-md py-6">
          {!isSupabaseConfigured && (
            <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-cobalt-600/25 bg-cobalt-600/10 p-3.5 text-xs text-foreground">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-cobalt-600 dark:text-cobalt-400" />
              <div>
                <p className="font-semibold">Supabase Connection Pending</p>
                <p className="mt-0.5 text-muted-foreground">
                  Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in{" "}
                  <code>.env</code> (see <code>SETUP_GUIDE.md</code>).
                </p>
              </div>
            </div>
          )}

          <Card className="border-border shadow-lg">
            <CardHeader className="space-y-2 pb-5">
              <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-xl border border-amber-400/30 bg-black shadow-sm">
                <img
                  src={defaultAsmLogo}
                  alt="ASM INTERIORS"
                  className="h-full w-full object-cover scale-[1.22]"
                />
              </div>
              <CardTitle className="text-2xl font-bold">
                Sign in to ASM INTERIORS
              </CardTitle>
              <CardDescription>
                Enter your Owner or Manager credentials to access your dashboard.
              </CardDescription>
            </CardHeader>

            <CardContent>
              {authError && (
                <div className="mb-4 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {authError}
                </div>
              )}

              {!resetMode ? (
                <form onSubmit={loginForm.handleSubmit(onLogin)} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="email">Email Address</Label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="email"
                        type="email"
                        placeholder="name@asminteriors.com"
                        className="pl-9"
                        {...loginForm.register("email")}
                      />
                    </div>
                    {loginForm.formState.errors.email && (
                      <p className="text-xs text-destructive">
                        {loginForm.formState.errors.email.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="password">Password</Label>
                      <button
                        type="button"
                        onClick={() => setResetMode(true)}
                        className="text-xs font-medium text-cobalt-600 hover:underline dark:text-cobalt-400"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="password"
                        type="password"
                        placeholder="••••••••"
                        className="pl-9"
                        {...loginForm.register("password")}
                      />
                    </div>
                    {loginForm.formState.errors.password && (
                      <p className="text-xs text-destructive">
                        {loginForm.formState.errors.password.message}
                      </p>
                    )}
                  </div>

                  <Button
                    type="submit"
                    className="h-10 w-full rounded-full bg-cobalt-600 text-white hover:bg-cobalt-500 shadow-md shadow-cobalt-600/25 font-semibold"
                    disabled={loginForm.formState.isSubmitting}
                  >
                    {loginForm.formState.isSubmitting ? "Signing In..." : "Sign In"}
                  </Button>
                </form>
              ) : (
                <form onSubmit={resetForm.handleSubmit(onResetPassword)} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="reset-email">Account Email</Label>
                    <Input
                      id="reset-email"
                      type="email"
                      placeholder="name@asminteriors.com"
                      {...resetForm.register("email")}
                    />
                    {resetForm.formState.errors.email && (
                      <p className="text-xs text-destructive">
                        {resetForm.formState.errors.email.message}
                      </p>
                    )}
                  </div>

                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="flex-1 rounded-full"
                      onClick={() => setResetMode(false)}
                    >
                      Back
                    </Button>
                    <Button
                      type="submit"
                      className="flex-1 rounded-full bg-cobalt-600 text-white hover:bg-cobalt-500"
                      disabled={resetForm.formState.isSubmitting}
                    >
                      Send Reset Link
                    </Button>
                  </div>
                </form>
              )}

              <p className="mt-5 text-center text-[11px] text-muted-foreground">
                Public registration is disabled. Manager logins are provisioned by the Owner.
              </p>
            </CardContent>
          </Card>
        </div>

        <p className="text-center text-xs text-muted-foreground lg:text-left">
          Authorized ASM INTERIORS Personnel Only
        </p>
      </div>
    </div>
  );
}
