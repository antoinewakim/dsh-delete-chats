// The on-screen half: the Delete menu item, its confirmation window, and the Undo message.
// Plain JavaScript in the app's module format; there is no build step.
window.__ModuleLoader__.load({ id: 'dsh-delete-chats', factory: (require) => {
  const React = require('react')
  const { Button, Modal } = require('@deepseek-ai/dsh-client-ui-primitives')
  const h = React.createElement
  const NS = 'deleteChats'

  const en = {
    menu: 'Delete', title: 'Delete this chat?', cancel: 'Cancel', close: 'Close', confirm: 'Delete', undo: 'Undo',
    body: '“{title}” will be removed from your list. Anything it is doing right now will stop. Its files move to the session-trash folder.',
    done: 'Chat deleted', failed: 'Could not delete this chat', undoFailed: 'Could not bring the chat back', restored: 'Chat restored',
  }
  const zh = {
    menu: '删除', title: '删除此会话？', cancel: '取消', close: '关闭', confirm: '删除', undo: '撤销',
    body: '“{title}”将从列表中移除，正在进行的任务会停止，文件会移到 session-trash 文件夹。',
    done: '会话已删除', failed: '无法删除此会话', undoFailed: '无法恢复会话', restored: '会话已恢复',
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

    async function undo(sessionId) {
      await call('undo', sessionId)
      await ctx.sessions.refresh()
      ctx.contextMenus.notify(t('restored'), true)
    }

    async function remove(sessionId) {
      // The app's own archive also closes the chat if it is the one on screen.
      await ctx.uiWorkspace.archiveSession(sessionId, { stopActivity: true })
      try {
        await call('trash', sessionId)
      } catch (error) {
        await ctx.uiWorkspace.unarchiveSession(sessionId).catch(() => {})
        throw error
      }
      ctx.contextMenus.notify(t('done'), true, {
        label: t('undo'), failureLabel: t('undoFailed'), run: () => undo(sessionId),
      })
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
