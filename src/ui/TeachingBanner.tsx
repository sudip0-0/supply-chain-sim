import type { TeachingPrompt } from '../engine'

interface TeachingBannerProps {
  prompts: TeachingPrompt[]
}

export function TeachingBanner({ prompts }: TeachingBannerProps) {
  if (prompts.length === 0) return null

  return (
    <aside className="teaching">
      <h3>Teaching mode</h3>
      <ul>
        {prompts.map((p) => (
          <li key={p.id} className={`teach-${p.severity}`}>
            <strong>{p.title}</strong>
            <p>{p.body}</p>
          </li>
        ))}
      </ul>
    </aside>
  )
}
