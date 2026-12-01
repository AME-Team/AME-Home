import { SOCIAL_ACCOUNTS } from '@/data/site'
import BrandIcon from '../icons/BrandIcon'

export default function SocialLinks({
  variant,
  className = '',
}: {
  variant: 'icons' | 'list'
  className?: string
}): React.ReactNode {
  if (variant === 'icons') {
    return (
      <ul className={`flex flex-wrap items-center gap-2 ${className}`}>
        {SOCIAL_ACCOUNTS.map((account) => (
          <li key={account.key}>
            <a
              href={account.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={account.label}
              title={account.label}
              className="inline-flex size-10 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-700 transition-colors duration-150 ease-out hover:border-primary-border hover:text-primary dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
            >
              <BrandIcon kind={account.key} className="size-5" />
            </a>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <ul className={`grid grid-cols-2 gap-x-12 gap-y-3 ${className}`}>
      {SOCIAL_ACCOUNTS.map((account) => (
        <li key={account.key}>
          <a
            href={account.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-sm text-gray-600 underline-offset-4 transition-colors duration-150 ease-out hover:text-primary hover:underline dark:text-gray-400"
          >
            <BrandIcon kind={account.key} className="size-4" />
            {account.label}
          </a>
        </li>
      ))}
    </ul>
  )
}
