// The on-screen half: the Delete menu item and its confirmation window.
// Plain JavaScript in the app's module format; there is no build step.
window.__ModuleLoader__.load({ id: 'dsh-delete-chats', factory: (require) => {
  const React = require('react')
  const { Button, Modal } = require('@deepseek-ai/dsh-client-ui-primitives')
  const h = React.createElement
  const NS = 'deleteChats'

  const en = {
    menu: 'Delete', title: 'Delete this chat permanently?', cancel: 'Cancel', close: 'Close', confirm: 'Delete',
    body: '“{title}” will be removed from your list. Anything it is doing right now will stop. Its files and any attachments no other chat uses are deleted for good. This cannot be undone.',
    done: 'Chat deleted', partly: 'Chat deleted, but some of its attachments or saved data could not be removed', failed: 'Could not delete this chat',
  }
  const zh = {
    menu: '删除', title: '永久删除此会话？', cancel: '取消', close: '关闭', confirm: '删除',
    body: '“{title}”将从列表中移除，正在进行的任务会停止，文件以及其他会话未使用的附件将被永久删除，且无法恢复。',
    done: '会话已删除', partly: '会话已删除，但部分附件或缓存数据未能清除', failed: '无法删除此会话',
  }

  function apply(ctx) {
    ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'delete-chats: text')
    const t = ctx.locale.bind(NS)

    let request = null
    const listeners = new Set()
    const ask = (next) => { request = next; for (const listener of listeners) listener() }
    const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener) }

    async function call(method, sessionId) {
      const result = await ctx.connection.rpc.call('/api', `deleteChats/${method}`, { args: { sessionId } })
      if (!result.ok) throw new Error(result.error.message)
      return result.value
    }

    /** Unsent drafts and panel settings the app keeps on screen's side, under names that end in the chat's id. */
    function forget(ids) {
      try {
        for (const key of Object.keys(localStorage)) if (ids.some((id) => key.endsWith(id))) localStorage.removeItem(key)
      } catch {
        // Storage can be switched off; then nothing was kept there.
      }
    }

    async function remove(sessionId) {
      // The app's own archive also closes the chat if it is the one on screen.
      await ctx.uiWorkspace.archiveSession(sessionId, { stopActivity: true })
      let result
      try {
        result = await call('deleteForever', sessionId)
      } catch (error) {
        await ctx.uiWorkspace.unarchiveSession(sessionId).catch(() => {})
        throw error
      }
      forget(result.deleted)
      ctx.contextMenus.notify(t(result.complete ? 'done' : 'partly'), result.complete)
    }

    function Form({ target }) {
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const close = () => { if (!busy) ask(null) }
      const confirm = () => {
        setBusy(true)
        setError(null)
        remove(target.sessionId).then(() => ask(null), (reason) => {
          setBusy(false)
          setError(`${t('failed')}: ${reason instanceof Error ? reason.message : String(reason)}`)
        })
      }
      return h(Modal, {
        open: true, onClose: close, closeLabel: t('close'), title: t('title'),
        description: t('body', { title: target.displayTitle }),
        footer: h(React.Fragment, null,
          h(Button, { variant: 'outline', disabled: busy, onClick: close }, t('cancel')),
          h(Button, { variant: 'outline', disabled: busy, onClick: confirm, style: { color: 'var(--dsw-alias-state-error-primary)' } },
            t('confirm'))),
      }, error === null ? null : h('div', { role: 'alert', style: { fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } }, error))
    }

    function Dialog() {
      const target = React.useSyncExternalStore(subscribe, () => request)
      return target === null ? null : h(Form, { target, key: target.sessionId })
    }

    ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'delete-chats' }, Dialog))

    const access = (sessionId) => ctx.remoteAccess.source('session', sessionId, 'workspace/archiveSession')
    ctx.effect(() => ctx.contextMenus.register({
      id: 'delete-chats',
      target: 'session',
      order: 700,
      observe: ({ sessionId }) => [ctx.locale, access(sessionId)],
      resolve: (target) => access(target.sessionId).getSnapshot()
        ? [{ id: 'delete', label: t('menu'), icon: { key: 'workspace.delete' }, danger: true, afterContent: true, run: () => ask(target) }]
        : [],
    }), 'delete-chats: menu')
  }

  return {
    inject: ['contextMenus', 'connection', 'locale', 'remoteAccess', 'sessions', 'slots', 'uiWorkspace'],
    apply,
  }
} })
