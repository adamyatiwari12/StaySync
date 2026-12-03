"use client";

import { useRef, useState, FC, FormEvent, ChangeEvent } from "react";
import { signin, signinWithGoogle } from "@/services/auth.services";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AuthResponse, LoginData } from "@/types/auth";
import { Mail, Lock, Eye, EyeOff } from "lucide-react";
import GoogleIdentityButton, { googleClientId } from "@/components/auth/GoogleIdentityButton";
import { saveAuthSession } from "@/lib/authSession";
import { getErrorMessage } from "@/lib/getErrorMessage";

interface FormErrors {
  email?: string;
  password?: string;
  code?: string;
}

const SigninPage: FC = () => {
  const router = useRouter();
  const [form, setForm] = useState<LoginData>({
    email: "",
    password: "",
    code: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const signInPending = useRef(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [apiError, setApiError] = useState("");

  const validateForm = (): boolean => {
    const newErrors: FormErrors = {};

    if (!form.code.trim()) {
      newErrors.code = "Stay ID is required";
    }

    if (!form.email.trim()) {
      newErrors.email = "Email is required";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
      newErrors.email = "Invalid email format";
    }

    if (!form.password) {
      newErrors.password = "Password is required";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setForm({ ...form, [name]: value });
    if (errors[name as keyof FormErrors]) {
      setErrors({ ...errors, [name]: undefined });
    }
  };

  const handleDemoLogin = (role: "admin" | "tenant") => {
    const demoData = role === "admin" 
      ? { email: "admin@gmail.com", password: "Admin@123", code: "DEL01" }
      : { email: "tenant@gmail.com", password: "Tenant@123", code: "DEL01" };
    
    setForm(demoData);
    setErrors({});
    setApiError("");
  };

  const completeSignIn = async (request: () => Promise<{ data: AuthResponse }>) => {
    if (signInPending.current) return;
    signInPending.current = true;
    setApiError("");
    setLoading(true);

    try {
      const { data } = await request();
      saveAuthSession(data);
      router.push(
        data.user.role === "admin"
          ? "/admin/dashboard"
          : "/tenant/dashboard"
      );
    } catch (error: unknown) {
      setApiError(getErrorMessage(error));
    } finally {
      signInPending.current = false;
      setLoading(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setApiError("");
    if (validateForm()) void completeSignIn(() => signin(form));
  };

  const handleGoogleSignIn = (credential: string) => {
    if (!form.code.trim()) return;
    setErrors({});
    void completeSignIn(() => signinWithGoogle({ code: form.code, credential }));
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4 py-12 ">
      <div className="w-full max-w-md ">
        <div className="bg-background-card rounded-2xl border border-border p-8">
          <div className="text-center mb-8">
            <h1 className="text-3xl font-bold mb-2">Welcome Back</h1>
            <p className="text-text-secondary">Sign in to StaySync</p>
          </div>

          {apiError && (
            <div role="alert" className="mb-6 p-3 rounded-lg bg-error/10 border border-error/30 text-error text-sm">
              {apiError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">

            <div>
              <label htmlFor="signin-pg-code" className="block text-sm font-medium mb-2">
                PG Code
              </label>
              <input
                id="signin-pg-code"
                type="text"
                name="code"
                value={form.code}
                onChange={handleChange}
                className={`w-full px-4 py-2 rounded-lg border ${
                  errors.code ? "border-error" : "border-border"
                } bg-background-muted`}
              />
              {errors.code && (
                <p className="mt-2 text-sm text-error">
                  {errors.code}
                </p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">
                Email Address
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-3 text-text-muted" size={20} />
                <input
                  type="email"
                  name="email"
                  value={form.email}
                  onChange={handleChange}
                  className={`w-full pl-10 pr-4 py-2 rounded-lg border ${
                    errors.email ? "border-error" : "border-border"
                  } bg-background-muted`}
                />
              </div>
              {errors.email && (
                <p className="mt-2 text-sm text-error">{errors.email}</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-3 text-text-muted" size={20} />
                <input
                  type={showPassword ? "text" : "password"}
                  name="password"
                  value={form.password}
                  onChange={handleChange}
                  className={`w-full pl-10 pr-4 py-2 rounded-lg border ${
                    errors.password ? "border-error" : "border-border"
                  } bg-background-muted`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-3"
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
              {errors.password && (
                <p className="mt-2 text-sm text-error">{errors.password}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => handleDemoLogin("admin")}
                className="py-2 px-4 rounded-lg border border-primary/30 text-primary text-sm font-medium hover:bg-primary/5 transition-colors"
              >
                Demo Admin
              </button>
              <button
                type="button"
                onClick={() => handleDemoLogin("tenant")}
                className="py-2 px-4 rounded-lg border border-primary/30 text-primary text-sm font-medium hover:bg-primary/5 transition-colors"
              >
                Demo Tenant
              </button>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2 rounded-lg bg-primary font-semibold"
            >
              {loading ? "Signing in…" : "Login"}
            </button>
          </form>

          {googleClientId && (
            <div className="mt-5 border-t border-border pt-5 text-center">
              {form.code.trim() ? (
                <GoogleIdentityButton busy={loading} onCredential={handleGoogleSignIn} />
              ) : (
                <p className="text-sm text-text-secondary">Enter your PG code to sign in with Google.</p>
              )}
            </div>
          )}

          <div className="mt-6 text-center">
            <p className="text-text-secondary text-sm">
              Don&apos;t have an account?{" "}
              <Link
                href="/signup"
                className="text-primary hover:underline font-medium"
              >
                Sign Up
              </Link>
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-x-3 gap-y-1 text-sm font-medium">
              <Link href="/join/pg" className="text-primary hover:underline">Create a PG by invitation</Link>
              <Link href="/join/co-admin" className="text-primary hover:underline">Join as a co-admin</Link>
            </div>
            <Link href="/superadmin/signin" className="mt-3 inline-block text-sm font-medium text-primary hover:underline">
              Superadmin sign-in
            </Link>
          </div>

          <div className="mt-8 pt-6 border-t border-border text-center">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary/5 text-primary text-xs font-medium border border-primary/10">
              <div className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
              Backend: Render Free Tier (may take a few seconds to wake up)
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SigninPage;
