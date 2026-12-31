import { AuthProvider, useAuth } from "@/context/AuthContext";
import { LocaleProvider, useLocale } from "@/context/LocaleContext";
import { SetupAlerts } from "@/components/SetupAlerts";
import { AuthPage } from "@/pages/AuthPage";
import { ChatPage } from "@/pages/ChatPage";

function Gate() {
  const { user, loading } = useAuth();
  const { tr } = useLocale();

  if (loading) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <div className="brand-mark">
            <span className="brand-orb" aria-hidden />
            <strong>{tr("brand")}</strong>
          </div>
          <p>{tr("loading")}</p>
        </div>
      </div>
    );
  }

  return user ? <ChatPage /> : <AuthPage />;
}

export default function App() {
  return (
    <LocaleProvider>
      <AuthProvider>
        <div className="app-shell">
          <SetupAlerts />
          <Gate />
        </div>
      </AuthProvider>
    </LocaleProvider>
  );
}
