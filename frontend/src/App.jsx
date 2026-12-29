import React, { useState, useEffect, useCallback, Suspense, lazy } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { api } from './services/api';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import MobileTopHeader from './components/MobileTopHeader';
import AssistantWidget from './components/support/AssistantWidget';
import OnboardingTour from './components/help/OnboardingTour';
import AnnouncementPopup from './components/AnnouncementPopup';
import { canSeeTab } from './data/helpGuide';
import MobileTabBar from './components/MobileTabBar';
import StaffManagementModal from './components/StaffManagementModal';
import PageSkeleton from './components/PageSkeleton';
import ErrorBoundary from './components/ErrorBoundary';
import OwnerOnlyPopup from './components/OwnerOnlyPopup';
import './index.css';
import { reloadForNewVersion } from './staleChunk';
import { PushBanner } from './components/PushToggle';
import WhatsNew from './components/WhatsNew';

// Performance Optimization: React Lazy Loading with Automatic Chunk-Retry
const lazyWithRetry = (importFn) =>
  lazy(async () => {
    try {
      return await importFn();
    } catch (error) {
      // An old tab after a new deploy: load the new version (see staleChunk.js)
      console.warn('Lazy chunk load failed:', error);
      if (reloadForNewVersion()) return new Promise(() => {});
      throw error;
    }
  });

const LandingPage = lazyWithRetry(() => import('./pages/LandingPage'));
const Analytics = lazyWithRetry(() => import('./pages/Analytics'));
const Leads = lazyWithRetry(() => import('./pages/Leads'));
const TaskManagement = lazyWithRetry(() => import('./pages/TaskManagement'));
const Activity = lazyWithRetry(() => import('./pages/Activity'));
const Outreach = lazyWithRetry(() => import('./pages/Outreach'));
const MyDays = lazyWithRetry(() => import('./pages/MyDays'));
const CalendarPage = lazyWithRetry(() => import('./pages/Calendar'));
const FollowUp = lazyWithRetry(() => import('./pages/FollowUp'));
const LoginPage = lazyWithRetry(() => import('./pages/LoginPage'));
const RegisterPage = lazyWithRetry(() => import('./pages/RegisterPage'));
const VerifyEmailPage = lazyWithRetry(() => import('./pages/VerifyEmailPage'));
const EmailMarketing = lazyWithRetry(() => import('./pages/EmailMarketing'));
const WhatsAppMarketing = lazyWithRetry(() => import('./pages/WhatsAppMarketing'));
const SocialMedia = lazyWithRetry(() => import('./pages/SocialMedia'));
const Quotations = lazyWithRetry(() => import('./pages/Quotations'));
const AiCalling = lazyWithRetry(() => import('./pages/AiCalling'));
const TeamReview = lazyWithRetry(() => import('./pages/TeamReview'));
const Support = lazyWithRetry(() => import('./pages/Support'));
const Shipping = lazyWithRetry(() => import('./pages/Shipping'));
const LeadSources = lazyWithRetry(() => import('./pages/LeadSources'));

const tabNames = {
  analytics: 'Analytics',
  leads: 'Leads',
  tasks: 'Task Management',
  activity: 'Activity',
  outreach: 'Outreach',
  mydays: 'My Days',
  followup: 'Follow up',
  calendar: 'Calendar',
  email: 'Email Marketing',
  whatsapp: 'WhatsApp Marketing',
  aicalls: 'AI Calling',
  social: 'Social Media',
  quotes: 'Quotations',
  review: 'Team Review',
  support: 'Help & Support',
  shipping: 'Shipping & Costing',
  sources: 'Lead Sources',
};

function AppContent() {
  const { user, profile, company, loading, isOwner, isStaff } = useAuth();
  // A return from Facebook login lands on /?tab=social
  // A return from Facebook login (?tab=social) or a tap on a phone notification (?tab=followup) opens that section
  const [activeTab, setActiveTabState] = useState(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('tab');
    return (fromUrl && Object.prototype.hasOwnProperty.call(tabNames, fromUrl) ? fromUrl : null) || localStorage.getItem('crm_active_tab') || 'analytics';
  });

  const setActiveTab = useCallback((tab) => {
    try { localStorage.setItem('crm_active_tab', tab); } catch { /* ignore */ }
    setActiveTabState(tab);
  }, []);

  // Which sections this user may open (owner: all; staff: what the owner switched on)
  const perms = profile?.permissions;
  const canSee = useCallback((tab) => canSeeTab(isStaff, perms, tab), [isStaff, perms]);

  // Other parts of the app (e.g. a notification) can ask to open a page
  useEffect(() => {
    const go = (e) => { if (e.detail && e.detail.tab) { localStorage.setItem('crm_active_tab', e.detail.tab); setActiveTabState(e.detail.tab); } };
    window.addEventListener('crm_navigate', go);
    return () => window.removeEventListener('crm_navigate', go);
  }, []);

  // Dedicated Route Detection (/login, /signup, /register)
  const getInitialAuthMode = () => {
    const p = window.location.pathname.toLowerCase();
    const h = window.location.hash.toLowerCase();
    if (p === '/login' || h.includes('/login') || h.includes('login')) return 'login';
    if (p === '/register' || p === '/signup' || h.includes('/register') || h.includes('/signup') || h.includes('register') || h.includes('signup')) return 'register';
    return 'landing';
  };

  const [authMode, setAuthMode] = useState(getInitialAuthMode);
  const [taskBadgeCount, setTaskBadgeCount] = useState(0);
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [staffToEdit, setStaffToEdit] = useState(null);
  const [loginInitialPersona, setLoginInitialPersona] = useState('owner');
  const [loginPrefillEmail, setLoginPrefillEmail] = useState('');

  const handleOpenStaffModal = (staff = null) => {
    setStaffToEdit(staff);
    setStaffModalOpen(true);
  };

  // Staff Section Access Enforcement: ensure staff lands on an allowed tab
  useEffect(() => {
    if (isStaff && profile?.permissions) {
      const perms = profile.permissions;
      const isAllowed = (tab) => {
        if (tab === 'analytics') return Boolean(perms.view_analytics);
        if (tab === 'leads') return perms.view_leads !== false;
        if (tab === 'tasks') return Boolean(perms.view_tasks);
        if (tab === 'activity') return Boolean(perms.view_activity);
        if (tab === 'outreach') return Boolean(perms.view_outreach);
        if (tab === 'mydays') return Boolean(perms.view_mydays);
        if (tab === 'followup') return Boolean(perms.view_followup);
        if (tab === 'email') return false; // owner-only premium feature
        if (tab === 'whatsapp') return perms.whatsapp_inbox === true; // staff the owner gave WhatsApp chats
        if (tab === 'aicalls') return false; // owner-only premium feature
        if (tab === 'social') return perms.social_media === true; // staff the owner gave access
        if (tab === 'quotes') return perms.quotations === true;
        if (tab === 'sources') return false; // owner only
        return true;
      };

      if (!isAllowed(activeTab)) {
        const priorityOrder = ['leads', 'tasks', 'followup', 'activity', 'outreach', 'mydays', 'analytics'];
        const fallback = priorityOrder.find((t) => isAllowed(t)) || 'leads';
        setActiveTab(fallback);
      }
    }
  }, [isStaff, profile, activeTab]);

  const navigateAuth = (mode) => {
    setAuthMode(mode);
    const targetPath = mode === 'login' ? '/login' : mode === 'register' ? '/signup' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ mode }, '', targetPath);
    }
  };

  // Handle browser popstate
  useEffect(() => {
    const handlePopState = () => {
      setAuthMode(getInitialAuthMode());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Purge all legacy dummy/seed data from browser localStorage on load
  useEffect(() => {
    try {
      // 1. Clean fake leads
      const storedLeads = localStorage.getItem('oneroot_leads_v3');
      if (storedLeads) {
        const parsed = JSON.parse(storedLeads);
        if (Array.isArray(parsed)) {
          const clean = parsed.filter(
            (l) =>
              !l.id?.startsWith('lead_') &&
              l.company_name !== 'Gk Optotorg LLC' &&
              l.company_name !== 'Baltimport LLC' &&
              l.company_name !== 'Al-Barakah Global Agro Foods LLC' &&
              l.name !== 'Gk Optotorg LLC'
          );
          if (clean.length !== parsed.length) {
            localStorage.setItem('oneroot_leads_v3', JSON.stringify(clean));
          }
        }
      }

      // 2. Clean fake tasks
      const storedTasks = localStorage.getItem('oneroot_tasks_v3');
      if (storedTasks) {
        const parsedTasks = JSON.parse(storedTasks);
        if (Array.isArray(parsedTasks)) {
          const cleanTasks = parsedTasks.filter((t) => !t.id?.startsWith('task_'));
          if (cleanTasks.length !== parsedTasks.length) {
            localStorage.setItem('oneroot_tasks_v3', JSON.stringify(cleanTasks));
          }
        }
      }

      // 3. Clean fake outreach logs
      const storedOutreach = localStorage.getItem('oneroot_outreach_v1');
      if (storedOutreach) {
        const parsedOutreach = JSON.parse(storedOutreach);
        if (Array.isArray(parsedOutreach)) {
          const cleanOutreach = parsedOutreach.filter((o) => !o.id?.startsWith('out_'));
          if (cleanOutreach.length !== parsedOutreach.length) {
            localStorage.setItem('oneroot_outreach_v1', JSON.stringify(cleanOutreach));
          }
        }
      }

      // 4. Clean fake mydays reports
      const storedMyDays = localStorage.getItem('oneroot_mydays_v1');
      if (storedMyDays) {
        const parsedMyDays = JSON.parse(storedMyDays);
        if (Array.isArray(parsedMyDays)) {
          const cleanMyDays = parsedMyDays.filter((m) => !m.id?.startsWith('report_'));
          if (cleanMyDays.length !== parsedMyDays.length) {
            localStorage.setItem('oneroot_mydays_v1', JSON.stringify(cleanMyDays));
          }
        }
      }
    } catch (e) {
      console.warn('Storage purge error:', e);
    }
  }, []);

  // Keep-alive heartbeat: ping backend health endpoint every 10 minutes so Render free-tier never sleeps during active browser sessions
  useEffect(() => {
    const keepAlive = () => {
      const apiBase = (api?.baseUrl || '').replace(/\/api\/v1\/?$/, '');
      if (apiBase) fetch(`${apiBase}/health`, { mode: 'no-cors' }).catch(() => {});
    };
    keepAlive();
    const interval = setInterval(keepAlive, 10 * 60 * 1000); // every 10 mins
    return () => clearInterval(interval);
  }, []);

  // Count overdue/due-soon tasks for badge
  useEffect(() => {
    if (!profile) return;
    const countTasks = async () => {
      // Badge = my open tasks that are overdue or due today (0 = no badge)
      try {
        const res = await api.getTasks();
        const list = Array.isArray(res?.data) ? res.data : [];
        const today = new Date();
        today.setHours(23, 59, 59, 999);
        const alertCount = list.filter((t) => {
          if (t.status === 'Completed' || t.status === 'Cancelled') return false;
          if (isStaff && t.assigned_to !== profile.id) return false;
          const due = new Date(t.due_date);
          return !Number.isNaN(due.getTime()) && due <= today;
        }).length;
        setTaskBadgeCount(alertCount);
      } catch {
        setTaskBadgeCount(0);
      }
    };
    countTasks();
  }, [profile, activeTab]);

  // Loading state
  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 p-6 md:p-10">
        <PageSkeleton />
      </div>
    );
  }


  // Public Dedicated Routes: Landing (/), Login (/login), Register (/signup)
  if (!user || !profile) {
    return (
      <Suspense fallback={<PageSkeleton />}>
        {authMode === 'landing' ? (
          <LandingPage
            onLoginClick={() => {
              setLoginInitialPersona('owner');
              navigateAuth('login');
            }}
            onRegisterClick={() => navigateAuth('register')}
          />
        ) : authMode === 'register' ? (
          <RegisterPage
            onSwitchToLogin={(persona, email) => {
              if (persona) setLoginInitialPersona(persona);
              if (email) setLoginPrefillEmail(email);
              navigateAuth('login');
            }}
            onBackToLanding={() => navigateAuth('landing')}
          />
        ) : (
          <LoginPage
            initialPersona={loginInitialPersona}
            initialEmail={loginPrefillEmail}
            onSwitchToRegister={() => navigateAuth('register')}
            onBackToLanding={() => navigateAuth('landing')}
          />
        )}
      </Suspense>
    );
  }

  // A new owner confirms the sign-up email (6-digit code) before the CRM opens
  if (profile.email_verified === false) {
    return (
      <Suspense fallback={<PageSkeleton />}>
        <VerifyEmailPage />
      </Suspense>
    );
  }

  // Main App Page Routing: EXACTLY the 7 sections from user screenshot
  const renderPage = () => {
    switch (activeTab) {
      case 'analytics':
        return <Analytics />;
      case 'leads':
        return <Leads />;
      case 'tasks':
        return <TaskManagement />;
      case 'activity':
        return (
          <Activity
            onNavigateToLeads={() => setActiveTab('leads')}
            onNavigateToMyDays={() => setActiveTab('mydays')}
          />
        );
      case 'outreach':
        return <Outreach />;
      case 'mydays':
        return <MyDays />;
      case 'followup':
        return <FollowUp />;
      case 'calendar':
        return <CalendarPage />;
      case 'aicalls':
        return isOwner ? <AiCalling /> : <Analytics />;
      case 'quotes':
        return isOwner || profile?.permissions?.quotations === true ? <Quotations isOwner={isOwner} /> : <Analytics />;
      case 'social':
        return isOwner || profile?.permissions?.social_media === true ? <SocialMedia /> : <Analytics />;
      case 'whatsapp':
        return isOwner || profile?.permissions?.whatsapp_inbox === true ? <WhatsAppMarketing onNavigateToLeads={() => setActiveTab('leads')} /> : <Analytics />;
      case 'email':
        return isOwner ? <EmailMarketing onNavigateToLeads={() => setActiveTab('leads')} /> : <Analytics />;
      case 'review':
        return <TeamReview />;
      case 'support':
        return <Support />;
      case 'shipping':
        return <Shipping />;
      case 'sources':
        return isOwner ? <LeadSources /> : <Analytics />;
      default:
        return <Analytics />;
    }
  };

  const breadcrumbPrefix = isStaff ? 'Staff Portal' : 'Main Menu';
  const displayCompanyName =
    profile?.company_name ||
    user?.company_name ||
    (company?.name && company.name !== 'Travel-Trade' ? company.name : null) ||
    'Global Export Trade';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col md:flex-row antialiased text-slate-900 dark:text-slate-100 transition-colors">
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        companyName={displayCompanyName}
        taskBadgeCount={taskBadgeCount}
        onOpenStaffModal={handleOpenStaffModal}
      />
      <div className="flex-1 flex flex-col min-w-0 md:pl-64">
        {/* Mobile Top Header: Slim, Clean Light Theme with Brand & Actions */}
        <MobileTopHeader
          companyName={displayCompanyName}
          onOpenStaffModal={handleOpenStaffModal}
        />
        
        {/* Desktop TopBar */}
        <div className="hidden md:block">
          <TopBar
            breadcrumb={`${breadcrumbPrefix} / ${tabNames[activeTab] || 'Dashboard'}`}
            onCustomizeWidget={() => {}}
            onOpenStaffModal={handleOpenStaffModal}
          />
        </div>

        {/* Main Content Area - with bottom padding on mobile so bottom bar never obscures content */}
        <main className="flex-1 p-3 sm:p-4 md:p-8 max-w-7xl w-full mx-auto pb-36 md:pb-24">
          <PushBanner />
          <ErrorBoundary>
            <Suspense fallback={<PageSkeleton />}>
              <div key={activeTab} className="page-enter">
                {renderPage()}
              </div>
            </Suspense>
          </ErrorBoundary>
        </main>

        {/* Mobile Bottom Tab Bar: Native App Bottom Nav */}
        <MobileTabBar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          taskBadgeCount={taskBadgeCount}
          onOpenStaffModal={handleOpenStaffModal}
        />
      </div>

      {/* First-login guided tour (skippable, replay from Help & Support) */}
      <OnboardingTour userId={profile?.id || user?.id} isOwner={isOwner} canSee={canSee} activeTab={activeTab} setActiveTab={setActiveTab} />
      {/* Release notes of new features, once per person */}
      <WhatsNew userId={profile?.id || user?.id} isOwner={isOwner} canSee={canSee} />

      {/* Important notices from the CRM admin (every screen size) */}
      <AnnouncementPopup userId={profile?.id || user?.id} />

      {/* Floating AI help assistant (every page) */}
      <AssistantWidget activeTab={activeTab} setActiveTab={setActiveTab} />

      {/* "Only the company owner can do this" (opened from any page, or when the server refuses a change) */}
      <OwnerOnlyPopup />

      {/* Owner Staff Management Modal */}
      {isOwner && (
        <StaffManagementModal
          isOpen={staffModalOpen}
          onClose={() => {
            setStaffModalOpen(false);
            setStaffToEdit(null);
          }}
          initialEditStaff={staffToEdit}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ThemeProvider>
  );
}
