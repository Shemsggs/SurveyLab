// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Settings } from '../../src/app/routes/Settings'

afterEach(cleanup)

it('displays the current appearance and submits an explicitly selected option', () => {
  const onChange = vi.fn(async () => {})
  render(<Settings theme="dark" loading={false} saving={false} error="" onChange={onChange} />)

  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Dark' }).checked).toBe(true)
  fireEvent.click(screen.getByRole('radio', { name: 'Light' }))

  expect(onChange).toHaveBeenCalledExactlyOnceWith('light')
})

it('disables the options until the stored appearance loads', () => {
  render(<Settings theme="system" loading saving={false} error="" onChange={vi.fn()} />)

  expect(screen.getByRole('radio', { name: 'Light' }).matches(':disabled')).toBe(true)
  expect(screen.getByRole('status').textContent).toBe('Loading appearance…')
})
