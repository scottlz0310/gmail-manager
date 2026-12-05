import { useEffect, useState } from "react";
import { fetchMe, type Me } from "./api/authApi";
import Dashboard from "./components/Dashboard";
import LoginPage from "./components/LoginPage";

export default function App() {
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    fetchMe()
      .then(setMe)
      .catch(() => setMe({ loggedIn: false }));
  }, []);

  if (me === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 text-gray-400 dark:text-gray-500">
        読み込み中...
      </div>
    );
  }

  if (!me.loggedIn) return <LoginPage />;
  return <Dashboard email={me.email ?? ""} onLogout={() => setMe({ loggedIn: false })} />;
}
