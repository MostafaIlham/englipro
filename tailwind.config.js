/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ep: {
          brand:         '#0A5C46', // Official EngliPro deep emerald green
          'brand-hover': '#084837',
          'brand-subtle':'#ECFDF5', // Soft emerald tint
          red:           '#F0483E', // Official logo red dot accent
          ink:           '#0B2A22', // Official deep forest ink
          bg:            '#F8FAFB', // Soft airy light background
          surface:       '#FFFFFF', // Crisp white cards
          border:        '#E2E8F0', // Soft card border
          primary:       '#0B2A22', // Primary high-contrast text
          secondary:     '#334155', // Body text
          muted:         '#64748B', // Supporting captions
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
        'soft': '0 4px 20px -2px rgba(10, 92, 70, 0.06), 0 2px 6px -1px rgba(10, 92, 70, 0.03)',
        'card-hover': '0 10px 25px -4px rgba(10, 92, 70, 0.12), 0 4px 10px -2px rgba(10, 92, 70, 0.05)',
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
