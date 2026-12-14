import React, { createContext, useContext, useState, useEffect } from 'react';

/** Light, Dark (graphite) and Midnight (deep blue). Both dark ones set the `dark` class. */
export const THEMES = [
  { id: 'light', label: 'Light', hint: 'Crisp daytime theme' },
  { id: 'dark', label: 'Dark', hint: 'Graphite, low glare' },
  { id: 'midnight', label: 'Midnight', hint: 'Deep blue for late nights' },
];
const IDS = THEMES.map((t) => t.id);

const ThemeContext = createContext({
  theme: 'light',
  isDark: false,
  toggleTheme: () => {},
  setTheme: () => {},
  nextTheme: 'dark',
});

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => {
    try {
      // Respect the person's own choice; otherwise start in Light
      const manualChoice = localStorage.getItem('crm_theme_manual');
      if (IDS.includes(manualChoice)) return manualChoice;
      localStorage.removeItem('crm_theme');
      localStorage.removeItem('crm_theme_mode');
    } catch {
      // Fallback
    }
    return 'light';
  });

  useEffect(() => {
    try {
      const dark = theme !== 'light';
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.setAttribute('data-theme', theme);
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', theme === 'midnight' ? '#050913' : theme === 'dark' ? '#09090b' : '#fafafa');
      localStorage.setItem('crm_theme', theme);
      localStorage.setItem('crm_theme_mode', theme);
    } catch (e) {
      console.warn('Could not persist theme:', e);
    }
  }, [theme]);

  const setTheme = (newTheme) => {
    if (!IDS.includes(newTheme)) return;
    try {
      localStorage.setItem('crm_theme_manual', newTheme);
      localStorage.setItem('crm_theme', newTheme);
    } catch {}
    setThemeState(newTheme);
  };

  const nextTheme = IDS[(IDS.indexOf(theme) + 1) % IDS.length];
  // The header button steps through Light → Dark → Midnight
  const toggleTheme = () => setTheme(nextTheme);

  return (
    <ThemeContext.Provider value={{ theme, isDark: theme !== 'light', toggleTheme, setTheme, nextTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
