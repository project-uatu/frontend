// Runs before the first paint, so a dark page never flashes white. It is a separate
// file because the content security policy blocks inline scripts.
// src/Theme.tsx takes over once the app has loaded.
{
  let appearance
  try {
    appearance = localStorage.getItem('uatu.appearance')
  } catch { /* Storage can be blocked. Follow the system. */ }
  const dark = appearance === 'dark' || (appearance !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}
