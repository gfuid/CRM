import React, { useState } from 'react';
import { avatarSrc, avatarFallback } from '../data/avatars';
import BrandLogo from './BrandLogo';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { LogOut, UserPlus, Sun, Moon, MoonStar } from 'lucide-react';
import UserProfileModal from './UserProfileModal';

export default function MobileTopHeader({ companyName, onOpenStaffModal }) {
  const { profile, signOut, isOwner } = useAuth();
  const { toggleTheme, nextTheme } = useTheme();
  const [profileOpen, setProfileOpen] = useState(false);

  return (
    <>
      <header className="md:hidden sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-4 py-2.5 shadow-xs transition-colors">
        <div className="flex items-center justify-between gap-2">
          {/* Brand & CRM Info */}
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo size={28} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-sm font-black text-slate-900 dark:text-white tracking-tight truncate">
                  {companyName || 'My Organization'}
                </span>
                <span
                  className={`text-[9px] font-extrabold uppercase px-1.5 py-0.2 rounded-full border ${
                    isOwner
                      ? 'bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                      : 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  }`}
                >
                  {isOwner ? 'Owner' : 'Staff'}
                </span>
              </div>
              <div className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 truncate">
                Export & Commodity Trade CRM
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Theme Switcher */}
            <button
              onClick={toggleTheme}
              className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title={`Switch to ${nextTheme === 'midnight' ? 'Midnight' : nextTheme === 'dark' ? 'Dark' : 'Light'} theme`}
              aria-label="Change theme"
            >
              {nextTheme === 'light' ? (
                <Sun size={15} className="text-amber-400" />
              ) : nextTheme === 'midnight' ? (
                <MoonStar size={15} className="text-sky-300" />
              ) : (
                <Moon size={15} className="text-slate-600" />
              )}
            </button>

            {isOwner && (
              <button
                onClick={onOpenStaffModal}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 text-xs font-bold hover:bg-emerald-100 transition-colors shadow-xs"
                title="Add New Staff Member"
              >
                <UserPlus size={13} className="text-emerald-700 dark:text-emerald-400" />
                <span className="hidden sm:inline">+ Staff</span>
              </button>
            )}

            {/* User Avatar with Profile Trigger */}
            <button
              onClick={() => setProfileOpen(true)}
              className="w-8 h-8 rounded-full bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-xs font-bold text-white overflow-hidden cursor-pointer"
              title="Open Profile Panel"
            >
              {profile?.avatar_url ? (
                <img
                  src={avatarSrc(profile.avatar_url, profile.id)}
                  onError={avatarFallback}
                  alt={profile.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                (profile?.name || 'P').slice(0, 2).toUpperCase()
              )}
            </button>

            <button
              onClick={signOut}
              className="flex items-center justify-center gap-1 min-w-9 min-h-9 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors cursor-pointer"
              title="Sign Out"
              aria-label="Logout"
            >
              <LogOut size={14} />
              <span className="hidden min-[420px]:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* User Profile Modal on Mobile */}
      <UserProfileModal isOpen={profileOpen} onClose={() => setProfileOpen(false)} />
    </>
  );
}
