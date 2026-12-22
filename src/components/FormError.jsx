import { useEffect, useRef } from 'react'

/**
 * Form-level error that scrolls into view and takes focus when it appears, so it is never
 * hidden below the fold of a long sheet. Pass focusOnShow={false} when the form moves focus
 * to the offending field instead (that field should point here with aria-describedby).
 *
 * Forms clear and re-set the error in one batched submit handler, so submitting again with
 * the same mistake leaves `message` unchanged and React skips the effect. To still bring the
 * error back into view, it also listens for its form's submit and reveals itself again once
 * React has committed, if it is still on screen.
 */
export default function FormError({ id, message, focusOnShow = true }) {
  const ref = useRef(null)

  useEffect(() => {
    const node = ref.current
    if (!message || !node) return undefined
    const reveal = () => {
      if (typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest' })
      if (focusOnShow) node.focus({ preventScroll: true })
    }
    reveal()

    const form = focusOnShow && typeof node.closest === 'function' ? node.closest('form') : null
    if (!form) return undefined
    let frame = 0
    const handleSubmit = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (node.isConnected) reveal()
      })
    }
    form.addEventListener('submit', handleSubmit)
    return () => {
      form.removeEventListener('submit', handleSubmit)
      cancelAnimationFrame(frame)
    }
  }, [message, focusOnShow])

  if (!message) return null

  return (
    <p id={id} ref={ref} role="alert" tabIndex={-1} className="form-error">
      {message}
    </p>
  )
}
