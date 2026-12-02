export const applyTheme = (theme: 'light' | 'dark') => {
  localStorage.setItem('gr_studios_theme', theme);
  const root = document.documentElement;
  if (theme === 'dark') {
    root.setAttribute('data-theme', 'dark');
    root.classList.add('dark');
  } else {
    root.setAttribute('data-theme', 'light');
    root.classList.remove('dark');
  }
};
