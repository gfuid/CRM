import React, { useState, useEffect, lazy, Suspense } from 'react';
import { avatarSrc, avatarFallback } from '../data/avatars';
import { api } from '../services/api';
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  MessageSquare,
  Bell,
  SlidersHorizontal,
  LogOut,
  Sun,
  Moon,
  MoonStar,
  User as UserIcon,
  Calculator,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import UserProfileModal from './UserProfileModal';
import PremiumPlanModal from './PremiumPlanModal';
import NotificationsPopover, { remindersToItems } from './NotificationsPopover';
import TradeNotesModal from './TradeNotesModal';
import DashboardCustomizerModal from './DashboardCustomizerModal';

// Loaded only when someone opens it, so the top bar stays light
const QuickCalculator = lazy(() => import('../pages/Shipping').then((m) => ({ default: m.QuickCalculator })));

export default function TopBar({
  breadcrumb = 'Main Menu / Dashboard',
  onOpenStaffModal,
  onCustomizeWidget: customOnCustomize,
}) {
  const { profile, user, signOut, isOwner } = useAuth();
  const { toggleTheme, nextTheme } = useTheme();

  // Interactive Modal States
  const [profileOpen, setProfileOpen] = useState(false);
  const [premiumOpen, setPremiumOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [hasUnread, setHasUnread] = useState(false);

  // Red dot only when there is something unread (server messages or reminders due today / overdue)
  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const [n, r] = await Promise.all([api.getNotifications().catch(() => null), api.getReminders().catch(() => null)]);
        const unreadMsgs = Array.isArray(n?.data) ? n.data.some((x) => !x.is_read) : false;
        const reminderCount = remindersToItems(r?.data).length;
        if (alive) setHasUnread(unreadMsgs || reminderCount > 0);
      } catch {
        if (alive) setHasUnread(false);
      }
    };
    if (!notifOpen) check();
    const t = setInterval(check, 5 * 60 * 1000);
    return () => { alive = false; clearInterval(t); };
  }, [notifOpen]);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);

  const parts = breadcrumb.split('/');
  const rootName = parts[0]?.trim() || 'Main Menu';
  const currentName = parts[1]?.trim() || 'Analytics';

  const displayName = profile?.name || profile?.full_name || user?.name || 'User';
  const displayRole = isOwner ? 'Owner' : (profile?.department || 'Staff');
  const avatarUrl = profile?.avatar_url;
  const initials = displayName.slice(0, 2).toUpperCase();

  return (
    <>
      <header className="sticky top-0 z-20 h-16 bg-white/80 dark:bg-slate-900/90 backdrop-blur-xl border-b border-slate-200/70 dark:border-slate-800 px-4 sm:px-6 lg:px-8 flex items-center justify-between transition-colors">
        {/* Left: Breadcrumbs & Navigation Controls */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => window.history.back()}
              className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
              aria-label="Go back"
            >
              <ChevronLeft size={14} />
            </button>
            <button
              onClick={() => window.history.forward()}
              className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
              aria-label="Go forward"
            >
              <ChevronRight size={14} />
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-xs md:text-sm min-w-0 truncate">
            <span className="hidden lg:inline text-slate-400 dark:text-slate-500 font-medium">{rootName}</span>
            <span className="hidden lg:inline text-slate-300 dark:text-slate-600">/</span>
            <span className="font-semibold text-slate-900 dark:text-white">{currentName}</span>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Interactive Crown Premium Access Pill */}
          <button
            onClick={() => setPremiumOpen(true)}
            className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 hover:text-amber-800 transition-colors cursor-pointer group"
            title="Click to view Premium Trade License & Unlocked Features"
          >
            <Crown size={14} className="text-amber-500 dark:text-amber-400" />
            <span>Premium</span>
          </button>

          {/* Action Buttons: Notes, Notifications, Dark Mode Toggle */}
          <div className="flex items-center gap-1">
            {/* Quick shipment / quotation calculator (opens over any page) */}
            <button
              onClick={() => setCalcOpen(true)}
              className="mr-1 h-9 px-3 rounded-xl flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
              title="Export price calculator: FOB, CFR and CIF for a quotation"
              aria-label="Quick calculator"
            >
              <Calculator size={16} />
              <span>Price calculator</span>
            </button>

            {/* Quick Trade Notes / Chat */}
            <button
              onClick={() => setNotesOpen(true)}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-white transition-colors cursor-pointer"
              title="Trade Notes & Internal Messages"
            >
              <MessageSquare size={16} />
            </button>

            {/* Notifications with relative popover */}
            <div className="relative">
              <button
                data-tour="notifications"
                onClick={() => setNotifOpen(!notifOpen)}
                className={`relative w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                  notifOpen
                    ? 'bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-white'
                }`}
                title="Trade Notifications & Alerts"
              >
                <Bell size={16} />
                {hasUnread && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900 animate-pulse" />
                )}
              </button>

              <NotificationsPopover isOpen={notifOpen} onClose={() => setNotifOpen(false)} />
            </div>

            {/* Dark Mode / Light Mode Switcher */}
            <button
              onClick={toggleTheme}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-amber-500 dark:hover:text-amber-300 transition-colors cursor-pointer"
              title={`Switch to ${nextTheme === 'midnight' ? 'Midnight' : nextTheme === 'dark' ? 'Dark' : 'Light'} theme`}
              aria-label="Change theme"
              data-theme-toggle
            >
              {nextTheme === 'light' ? (
                <Sun size={16} className="text-amber-400 transition-transform rotate-0 hover:rotate-45" />
              ) : nextTheme === 'midnight' ? (
                <MoonStar size={16} className="text-sky-300 transition-transform -rotate-12 hover:rotate-0" />
              ) : (
                <Moon size={16} className="text-slate-600 transition-transform -rotate-12 hover:rotate-0" />
              )}
            </button>
          </div>

          {/* Customize Widget Button */}
          <button
            className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            onClick={() => {
              if (customOnCustomize) customOnCustomize();
              setCustomizerOpen(true);
            }}
            title="Configure Dashboard Widgets & Preferences"
          >
            <SlidersHorizontal size={14} />
            <span>Customize</span>
          </button>



          {/* User Profile Avatar & Signout with Panel Opener */}
          <div className="flex items-center gap-1.5 pl-2 sm:pl-3 border-l border-slate-200 dark:border-slate-800 shrink-0">
            {/* Interactive User Avatar / Details Trigger */}
            <button
              onClick={() => setProfileOpen(true)}
              className="flex items-center gap-2 p-1 sm:px-1.5 sm:py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer group text-left"
              title={`View Profile & Activity: ${displayName} (${displayRole})`}
            >
              <div className="w-8 h-8 rounded-full bg-slate-900 dark:bg-slate-700 text-white flex items-center justify-center font-semibold text-xs ring-1 ring-slate-200 dark:ring-slate-700 overflow-hidden">
                {avatarUrl ? (
                  <img src={avatarSrc(avatarUrl, profile?.id)} onError={avatarFallback} alt={displayName} className="w-full h-full object-cover" />
                ) : (
                  <span>{initials}</span>
                )}
              </div>
              <div className="hidden lg:block text-left">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 leading-tight">
                  {displayName}
                </div>
                <div className="text-[10px] text-slate-400 capitalize">
                  {displayRole}
                </div>
              </div>
            </button>

            {/* Quick Prominent Sign Out */}
            <button
              onClick={signOut}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
              title="Sign Out of Travel-Trade CRM"
            >
              <LogOut size={14} />
              <span className="inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Modals */}
      <UserProfileModal isOpen={profileOpen} onClose={() => setProfileOpen(false)} />
      <PremiumPlanModal isOpen={premiumOpen} onClose={() => setPremiumOpen(false)} />
      <TradeNotesModal isOpen={notesOpen} onClose={() => setNotesOpen(false)} />
      {calcOpen && (
        <Suspense fallback={null}>
          <QuickCalculator isOpen={calcOpen} onClose={() => setCalcOpen(false)} />
        </Suspense>
      )}
      <DashboardCustomizerModal
        isOpen={customizerOpen}
        onClose={() => setCustomizerOpen(false)}
      />
    </>
  );
}
