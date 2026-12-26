// Browser notifications for order updates ("On the way", "Delivered"). Permission is asked only right after the
// user places an order, never on page load.
export function askNotificationPermission() {
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission().catch(() => {})
}

export function notify(title: string, body: string, url?: string) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false
  try {
    const n = new Notification(title, { body, icon: '/favicon.svg', tag: title + body })
    if (url) n.onclick = () => { window.focus(); window.location.href = url }
    return true
  } catch { return false }
}
