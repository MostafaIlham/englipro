/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        ep: {
          bg:            'var(--ep-bg)',
          surface:       'var(--ep-surface)',
          raised:        'var(--ep-raised)',
          border:        'var(--ep-border)',
          accent:        'var(--ep-accent)',
          'accent-hover':'var(--ep-accent-hover)',
          'accent-subtle':'var(--ep-accent-subtle)',
          primary:       'var(--ep-primary)',
          secondary:     'var(--ep-secondary)',
          muted:         'var(--ep-muted)',
          success:       'var(--ep-success)',
          error:         'var(--ep-error)',
        },
      },
      fontFamily: {
        display: ['"Playfair Display"', 'Georgia', 'serif'],
        bengali: ['"Noto Sans Bengali"', 'system-ui', 'sans-serif'],
        body:    ['ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        ui:      ['ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
      },
      borderRadius: {
        card: '20px',
        btn:  '12px',
        pill: '9999px',
      },
      boxShadow: {
        'soft': '0 4px 20px -2px rgba(15, 23, 42, 0.05), 0 2px 6px -1px rgba(15, 23, 42, 0.02)',
        'card-hover': '0 10px 25px -4px rgba(37, 99, 235, 0.1), 0 4px 10px -2px rgba(37, 99, 235, 0.04)',
      },
      animation: {
        'slide-up': 'slideUp 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
        'fade-in':  'fadeIn 0.25s ease-out',
      },
      keyframes: {
        slideUp: {
          '0%':   { transform: 'translateY(12px)', opacity: '0' },
          '100%': { transform: 'translateY(0)',     opacity: '1' },
        },
        fadeIn: {
          '0%':   { opacity: '0' },
          '100%': { opacity: '1' },
        },
      },
    },
  },
  plugins: [],
}
