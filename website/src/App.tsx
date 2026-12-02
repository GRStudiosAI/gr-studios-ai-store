import React, { useState, useEffect } from "react";
import { AccountSectionPage } from "./components/AccountSectionPage";
import { LoginView } from "./components/LoginView";
import { useAuth } from "./components/AuthProvider";
import { logout } from "./services/firebase";
import {
  LogOut,
  LogIn,
  ShoppingCart,
  ShoppingBag,
  HelpCircle,
  Sun,
  Moon,
  ArrowLeft,
  Search,
  Disc,
  Zap,
  Activity,
  Box,
  Star,
  Gift,
  Crown
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { cn } from "./lib/utils";
import { applyTheme } from "./lib/theme";
import { Logo } from "./components/Logo";
import { ProfileDropdown } from "./components/ProfileDropdown";
import { StoreView } from "./components/StoreView";

import { BugReportModal } from "./components/BugReportModal";
import { CartDrawer } from "./components/CartDrawer";
import { useCart } from "./components/CartContext";

const categories = [
  { id: 'All', label: 'All', icon: Search },
  { id: 'Subscriptions', label: 'Plans', icon: Crown },
  { id: 'VIP', label: 'Movies', icon: Crown },
  { id: 'Music', label: 'Music', icon: Disc },
  { id: 'Merch', label: 'Merch', icon: Zap },
  { id: 'Digital', label: 'Pictures', icon: Activity },
  { id: 'Storage', label: 'Storage', icon: Box },
  { id: 'Donations', label: 'Donations', icon: Gift },
];

export default function App() {
  const { user, profile } = useAuth();
  const { cartCount } = useCart();

  const [theme, setTheme] = useState(
    () => localStorage.getItem("gr_studios_theme") || "light",
  );
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isBugReportOpen, setIsBugReportOpen] = useState(false);

  // Persistence logic
  const [currentTab, setCurrentTab] = useState("store");
  const [selectedCategory, setSelectedCategory] = useState("All");

  useEffect(() => {
    applyTheme(theme as "light" | "dark");
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("gr_studios_current_tab", currentTab);
  }, [currentTab]);

  useEffect(() => {
    if (user && currentTab === "login") {
      navigateTo("store");
    }
  }, [user, currentTab]);

  const toggleTheme = () => {
    const nextTheme = theme === "light" ? "dark" : "light";
    setTheme(nextTheme);
    applyTheme(nextTheme);
  };

  const navigateTo = (tabId: string) => {
    setCurrentTab(tabId);
  };

  console.log("App Rendering - currentTab:", currentTab);

  return (
    <div className="flex flex-col h-[100dvh] bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 selection:bg-blue-600 selection:text-white font-sans scroll-smooth pt-14">
      <header className="fixed top-0 left-0 right-0 h-14 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between bg-white dark:bg-zinc-900 px-4 shrink-0 shadow-sm z-50">
        <div className="flex items-center gap-4">
          <Logo className="w-5 h-5" />

          {/* Navigation Links */}
          <nav className="flex items-center gap-6 min-w-0 max-w-[48vw] lg:max-w-none overflow-x-auto scrollbar-none">
            <div className="flex items-center gap-1 whitespace-nowrap">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => {
                    setSelectedCategory(cat.id);
                    navigateTo("store");
                  }}
                  className={cn(
                    "px-3 py-1 text-[10px] uppercase font-black tracking-widest transition-all text-[var(--text-secondary)] hover:text-blue-600 items-center gap-2",
                    "flex shrink-0",
                    currentTab === "store" && selectedCategory === cat.id
                      ? "text-blue-600"
                      : "",
                  )}
                >
                  <cat.icon size={12} />
                  {cat.label}
                </button>
              ))}
            </div>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => setIsCartOpen(true)}
            className="relative p-2 text-[var(--text-secondary)] hover:text-blue-600 transition-colors animate-fade-in"
            title="Cart"
          >
            <ShoppingCart size={20} />
            {cartCount > 0 && (
              <span className="absolute top-0 right-0 w-4 h-4 bg-blue-600 text-white text-[8px] font-black rounded-full flex items-center justify-center animate-pulse border border-zinc-950">
                {cartCount}
              </span>
            )}
          </button>
          <button
            onClick={toggleTheme}
            className="text-[var(--text-secondary)] hover:text-blue-600 transition-colors"
            title="Toggle Theme"
          >
            {theme === "light" ? <Sun size={20} /> : <Moon size={20} />}
          </button>
          
          {user ? (
            <ProfileDropdown
              user={user}
              profile={profile}
              onNavigate={navigateTo}
              onLogout={logout}
              onBugReport={() => setIsBugReportOpen(true)}
              onSupport={() =>
                window.open("https://legal.grstudios.shop/mediastore", "_blank")
              }
            />
          ) : (
            <button
              onClick={() => setCurrentTab("login")}
              className="text-[var(--text-secondary)] hover:text-blue-600 transition-colors flex items-center gap-2 text-[10px] font-black uppercase tracking-widest"
              title="Log In"
            >
              Sign In
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto overflow-x-hidden min-h-0 flex flex-col min-w-0 bg-white dark:bg-zinc-950 relative">
        <div className="flex-1 relative w-full">
            <AnimatePresence mode="wait">
                <motion.div
                key={currentTab + selectedCategory}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="flex flex-col relative z-10 w-full min-h-full"
                >
                {currentTab === "store" && <StoreView category={selectedCategory} />}
                {currentTab === "login" && <LoginView />}
                {currentTab.startsWith("settings") && <AccountSectionPage tab={currentTab} />}
                </motion.div>
            </AnimatePresence>
        </div>
      </main>

      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        onCheckout={() => {
          setIsCartOpen(false);
          alert("CHECKOUT_UPLINK_INITIALIZED: Establishing checkout tunnel...");
        }}
      />

      <BugReportModal
        isOpen={isBugReportOpen}
        onClose={() => setIsBugReportOpen(false)}
      />
    </div>
  );
}
