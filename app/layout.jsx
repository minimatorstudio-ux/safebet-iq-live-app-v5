import './globals.css';

export const metadata = {
  title: 'SafeBet IQ Live',
  description: 'Educational sports prediction dashboard using live odds feeds and a disciplined 70%+ model rule.'
};

const themeScript = `
(function () {
  try {
    var preference = localStorage.getItem('safebet-theme-preference') || 'system';
    var systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    var theme = preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  } catch (error) {
    document.documentElement.dataset.theme = 'light';
    document.documentElement.style.colorScheme = 'light';
  }
})();
`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
