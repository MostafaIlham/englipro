/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: 'rgb(var(--paper) / <alpha-value>)',
        surface: {
          DEFAULT: 'rgb(var(--surface) / <alpha-value>)',
          2:       'rgb(var(--surface-2) / <alpha-value>)',
        },
        ink: {
          DEFAULT: 'rgb(var(--ink) / <alpha-value>)',
          2:       'rgb(var(--ink-2) / <alpha-value>)',
          3:       'rgb(var(--ink-3) / <alpha-value>)',
        },
        brand: {
          DEFAULT: 'rgb(var(--brand) / <alpha-value>)',
          50:      'rgb(var(--brand-50) / <alpha-value>)',
          100:     'rgb(var(--brand-100) / <alpha-value>)',
          600:     'rgb(var(--brand-600) / <alpha-value>)',
          800:     'rgb(var(--brand-800) / <alpha-value>)',
          900:     'rgb(var(--brand-900) / <alpha-value>)',
        },
        leaf: {
          DEFAULT: 'rgb(var(--leaf) / <alpha-value>)',
          soft:    'rgb(var(--leaf-soft) / <alpha-value>)',
        },
        gold: {
          DEFAULT: 'rgb(var(--gold) / <alpha-value>)',
          soft:    'rgb(var(--gold-soft) / <alpha-value>)',
          ink:     'rgb(var(--gold-ink) / <alpha-value>)',
        },
        terra: {
          DEFAULT: 'rgb(var(--terra) / <alpha-value>)',
          soft:    'rgb(var(--terra-soft) / <alpha-value>)',
        },
        nav: 'rgb(var(--nav) / <alpha-value>)',
        ep: {
          brand:         '#08543F', // Deep emerald hero green
          'brand-hover': '#064030',
          'brand-subtle':'#E8F5EE', // Soft emerald tint
          lime:          '#C6F36B', // Crisp lime CTA pill
          'lime-soft':   '#DCF69A', // Soft lime Bento card
          'dark-pill':   '#11231D', // Floating dark nav pill
          amber:         '#FFD466', // Warm amber streak card
          red:           '#F0483E', // Accent red
          ink:           '#11231D', // Deep forest ink
          bg:            '#FAF9F5', // Warm paper background
          surface:       '#FFFFFF', // Pure white cards
          border:        '#EAE6DC', // Soft paper border
          primary:       '#11231D',
          secondary:     '#33413B',
          muted:         '#64746E',
        },
      },
      fontFamily: {
        sans:    ['Inter', '"Hind Siliguri"', 'system-ui', 'sans-serif'],
        serif:   ['"Source Serif 4"', '"Hind Siliguri"', 'Georgia', 'serif'],
        display: ['Inter', '"Hind Siliguri"', 'system-ui', 'sans-serif'],
        bengali: ['"Hind Siliguri"', 'Inter', 'system-ui', 'sans-serif'],
        body:    ['"Source Serif 4"', '"Hind Siliguri"', 'Georgia', 'serif'],
        ui:      ['Inter', '"Hind Siliguri"', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        card: '20px',
        hero: '28px',
        btn:  '12px',
        pill: '9999px',
      },
      boxShadow: {
        'e1':         '0 1px 2px rgb(20 40 30 / 0.06), 0 1px 1px rgb(20 40 30 / 0.04)',
        'e2':         '0 4px 12px -2px rgb(20 40 30 / 0.08), 0 2px 4px rgb(20 40 30 / 0.04)',
        'e3':         '0 12px 32px -8px rgb(10 40 30 / 0.22), 0 4px 8px rgb(10 40 30 / 0.08)',
        'soft':       '0 4px 20px -2px rgba(10, 92, 70, 0.06), 0 2px 6px -1px rgba(10, 92, 70, 0.03)',
        'card-hover': '0 10px 25px -4px rgba(10, 92, 70, 0.12), 0 4px 10px -2px rgba(10, 92, 70, 0.05)',
      },
      transitionDuration: {
        600: '600ms',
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
