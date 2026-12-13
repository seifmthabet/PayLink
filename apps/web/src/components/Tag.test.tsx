import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Tag } from './Tag'
import type { TagTone } from './Tag'

const tones: TagTone[] = ['gray', 'green', 'red', 'yellow', 'blue']

describe('Tag', () => {
  it('renders every tone with its tint class', () => {
    render(
      <>
        {tones.map((tone) => (
          <Tag key={tone} tone={tone}>
            {tone}
          </Tag>
        ))}
      </>,
    )

    for (const tone of tones) {
      expect(screen.getByText(tone)).toHaveClass(`tag--${tone}`)
    }
  })
})
