import './Landing.css'
import { useEffect } from 'react'
import ContactForm from './ContactForm'
import { applySeo, removeStructuredData, setStructuredData } from '../utils/seo'
import { FAQS as faqs, HOME_GUIDES, pageMetadata, pageSchema } from '../content/site.mjs'
import { PublicHeader, PublicFooter } from './PublicNavigation'
import {
  ExpenseIcon,
  IncomeIcon,
  WalletIcon,
  TrendUpIcon,
  ChartIcon,
  ActivityIcon
} from './Icons'

const featureCards = [
  {
    icon: ExpenseIcon,
    title: 'Expense tracking',
    description: 'Record each expense with its date, category, and account, then search or filter your history.'
  },
  {
    icon: IncomeIcon,
    title: 'Income tracking',
    description: 'Record salary, freelance, and other income, and compare it with your spending for the month.'
  },
  {
    icon: WalletIcon,
    title: 'Cash, bank, and e-wallet accounts',
    description: 'Label accounts for cash, banks, cards, GCash, or Maya and see every balance together. You enter the records; nothing connects to your accounts.'
  },
  {
    icon: TrendUpIcon,
    title: 'Savings goals',
    description: 'Set a target, record contributions and withdrawals, and see how much is left. Investment tracking is available with Pro.'
  },
  {
    icon: ChartIcon,
    title: 'Monthly category budgets',
    description: 'Set a limit for each category and see what you have spent and what remains this month.'
  },
  {
    icon: ActivityIcon,
    title: 'Web app, Android in testing',
    description: 'Use the website now. The Android app is currently in closed testing for selected testers.'
  }
]

const proofPoints = [
  { value: 'Web + Android Test', label: 'Web available now; Android is in closed testing.' },
  { value: 'Realtime Sync', label: 'Updates flow across devices as your data changes.' },
  { value: 'Private By Default', label: 'Your financial records stay scoped to your account.' }
]

const benefitColumns = [
  {
    eyebrow: 'Recording',
    items: [
      'Quick income, expense, and transfer logging',
      'Clean views for accounts, categories, and trends',
      'Excel export and import when you need portability'
    ]
  },
  {
    eyebrow: 'Reviewing',
    items: [
      'See income against spending each month',
      'Spot categories close to or over budget',
      'Follow progress toward savings goals'
    ]
  }
]


export default function Landing({ onOpenAuthRoute }) {
  const openAuthRoute = (mode = 'login') => {
    if (typeof onOpenAuthRoute === 'function') onOpenAuthRoute(mode)
    else window.location.assign(mode === 'signup' ? '/signup' : '/login')
  }

  useEffect(() => {
    const previousTheme = document.body.dataset.theme
    const appearance = window.matchMedia('(prefers-color-scheme: dark)')
    const applySystemAppearance = () => {
      const theme = appearance.matches ? 'dark' : 'light'
      document.body.dataset.theme = theme
      document.documentElement.style.colorScheme = theme
    }

    applySystemAppearance()
    appearance.addEventListener('change', applySystemAppearance)

    const metadata = pageMetadata('/')
    applySeo(metadata)
    setStructuredData('pitaka-page-schema', pageSchema(metadata))

    return () => {
      appearance.removeEventListener('change', applySystemAppearance)
      if (previousTheme) {
        document.body.dataset.theme = previousTheme
        document.documentElement.style.colorScheme = previousTheme
      }
      removeStructuredData('pitaka-page-schema')
    }
  }, [])

  return (
    <div className="landing-page">
      <PublicHeader path="/" />
      <section className="landing-hero">
        <div className="landing-container">
          <div className="landing-hero-layout">
            <div className="landing-hero-copy">
              <span className="landing-eyebrow">Budget with more control and less noise</span>
              <h1>{pageMetadata('/').heading}</h1>
              <p className="landing-hero-description">
                Pitaka is a personal finance and budget tracker for individuals and households. Record expenses, income, accounts, and savings goals in Philippine pesos or US dollars, then review your month in one place.
              </p>

              <div className="landing-cta-buttons">
                <button onClick={() => openAuthRoute('signup')} className="landing-btn landing-btn-primary">
                  Get started free
                </button>
              </div>

              <div className="landing-proof-strip">
                {proofPoints.map((point) => (
                  <div key={point.value} className="landing-proof-card">
                    <strong>{point.value}</strong>
                    <span>{point.label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="landing-hero-showcase landing-hero-showcase--screens">
              <figure className="landing-screenshot-frame landing-screenshot-frame--desktop">
                <picture>
                  <source media="(min-width: 981px)" srcSet="/pitaka-dashboard-desktop-cropped.webp" />
                  <img
                    src="/pitaka-dashboard-desktop.webp"
                    alt="Pitaka personal finance dashboard on desktop showing budget overview, expense tracking, income totals, and monthly net position"
                    width="1600"
                    height="1000"
                  />
                </picture>
              </figure>

              <figure className="landing-screenshot-frame landing-screenshot-frame--mobile">
                <img
                  src="/pitaka-dashboard-mobile.webp"
                  alt="Pitaka mobile budget tracker interface showing account balances, income and expense cards, and quick finance navigation"
                  width="900"
                  height="1600"
                />
              </figure>
            </div>
          </div>

          <div className="landing-hero-divider" aria-hidden="true" />
        </div>
      </section>

      <section className="landing-features" id="features">
        <div className="landing-container">
          <div className="landing-section-heading">
            <span className="landing-eyebrow">Features</span>
            <h2>What you can track with Pitaka</h2>
            <p>
              Income, expenses, accounts, budgets, and savings goals are free in Philippine pesos and US dollars. Pro is an optional one-time upgrade.
            </p>
          </div>

          <div className="landing-features-grid">
            {featureCards.map(({ icon, title, description }) => (
              <article key={title} className="landing-feature-card">
                <div className="landing-feature-icon">
                  {icon({ size: 28 })}
                </div>
                <h3>{title}</h3>
                <p>{description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="landing-editorial-band" id="about">
        <div className="landing-container landing-editorial-layout">
          <div className="landing-editorial-copy">
            <span className="landing-eyebrow">How it works</span>
            <h2>Track your money without linking a bank</h2>
            <p>
              Add your accounts, record income and expenses as they happen, and set a budget for each category. Pitaka adds up your entries so you can see your balances, spending, and remaining budget in one place.
            </p>
          </div>
          <div className="landing-editorial-note">
            <p>
              Pitaka never asks for your bank or e-wallet login. It does not hold, send, or lend money.
            </p>
          </div>
        </div>
      </section>

      <section className="landing-benefits">
        <div className="landing-container">
          <div className="landing-section-heading">
            <span className="landing-eyebrow">Why Pitaka</span>
            <h2>Simple to record, easy to review</h2>
          </div>

          <div className="landing-benefits-columns">
            {benefitColumns.map((column) => (
              <article key={column.eyebrow} className="landing-benefits-column">
                <span className="landing-benefits-eyebrow">{column.eyebrow}</span>
                <ul className="landing-benefits-list">
                  {column.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="landing-faq" id="help">
        <div className="landing-container">
          <div className="landing-section-heading">
            <span className="landing-eyebrow">Questions</span>
            <h2>Common questions about Pitaka</h2>
          </div>

          <div className="landing-faq-grid">
            {faqs.map((item) => (
              <article key={item.question} className="landing-faq-card">
                <h3>{item.question}</h3>
                <p>{item.answer}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="landing-contact" id="contact">
        <div className="landing-container">
          <div className="landing-contact-shell">
            <div className="landing-contact-intro">
              <span className="landing-eyebrow">Open Line</span>
              <h2>Feedback, suggestions, or concerns</h2>
              <p>
                Send a note directly from the site if you found a bug, want a feature, or need to raise a concern about the app.
              </p>
            </div>
            <ContactForm />
          </div>
        </div>
      </section>

      <section className="landing-cta" id="pricing">
        <div className="landing-container landing-cta-shell">
          <div>
            <span className="landing-eyebrow">Start Now</span>
            <h2>Start tracking your budget for free</h2>
            <p>Create an account, add your first balance, and record today’s expenses.</p>
          </div>
          <button onClick={() => openAuthRoute('signup')} className="landing-btn landing-btn-primary landing-btn-lg">
            Create free account
          </button>
        </div>
      </section>

      <section className="landing-blog-teaser">
        <div className="landing-container landing-blog-shell">
          <div>
            <span className="landing-eyebrow">Guides</span>
            <h2>Budgeting guides for everyday money in the Philippines</h2>
            <ul className="landing-guide-list">
              {HOME_GUIDES.map(({ slug, title }) => <li key={slug}><a href={`/blogs/${slug}`}>{title}</a></li>)}
            </ul>
          </div>
          <a href="/blogs" className="landing-btn landing-btn-secondary landing-btn-lg">
            See all guides
          </a>
        </div>
      </section>

      <PublicFooter />
    </div>
  )
}
