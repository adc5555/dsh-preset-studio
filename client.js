/**
 * dsh-preset-studio —— 浏览器半边。
 *
 * 界面上不出现任何 YAML：左侧工具区一行入口，主区一张页面——
 * 新建（选模板）、编辑（名称/描述/人设/插件开关与排序）、删除。
 * 行级操作先在本地累积成 ops，点「保存」一次性提交，宿主只写一次补丁。
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-preset-studio',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback } = React;

    const PANEL_ID = 'preset-studio';
    const LABEL = '新建预设';
    /** 客户端自带的虚拟模板：host 认这个 id，落成空清单。 */
    const EMPTY_TEMPLATE = { id: '__empty', name: '空白（无插件）', broken: null };

    /** 部署可能挂在子路径下，基址取 UI 自己的目录，和 dsh-market 同款做法。 */
    function api(path) {
      if (typeof document === 'undefined') return '/dsh-preset-studio/' + path;
      return new URL('dsh-preset-studio/' + path, document.baseURI).pathname;
    }

    async function call(path, init) {
      const response = await fetch(api(path), {
        cache: 'no-store',
        ...init,
        headers: { 'content-type': 'application/json', ...(init && init.headers) },
      });
      const body = await response.json().catch(() => ({ ok: false, error: '响应不是 JSON' }));
      if (!body.ok) throw new Error(body.error || '请求失败');
      return body;
    }

    const S = {
      host: {
        height: '100%',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        color: 'var(--dsw-alias-label-primary)',
      },
      page: {
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        padding: '24px 28px 40px',
        maxWidth: 760,
        boxSizing: 'border-box',
      },
      title: { margin: 0, fontSize: 18, fontWeight: 600 },
      hint: { margin: '6px 0 20px', fontSize: 12, lineHeight: 1.6, color: 'var(--dsw-alias-label-tertiary)' },
      card: {
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 10,
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        marginBottom: 20,
      },
      field: { display: 'flex', flexDirection: 'column', gap: 4 },
      label: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' },
      input: {
        height: 30,
        padding: '0 8px',
        boxSizing: 'border-box',
        fontSize: 13,
        color: 'var(--dsw-alias-label-primary)',
        background: 'var(--dsw-alias-bg-layer-1)',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 6,
        outline: 'none',
      },
      textarea: {
        minHeight: 96,
        padding: '8px',
        boxSizing: 'border-box',
        fontSize: 13,
        lineHeight: 1.6,
        resize: 'vertical',
        color: 'var(--dsw-alias-label-primary)',
        background: 'var(--dsw-alias-bg-layer-1)',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 6,
      },
      row: { display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' },
      button: {
        height: 28,
        padding: '0 12px',
        fontSize: 12,
        cursor: 'pointer',
        color: 'var(--dsw-alias-label-primary)',
        background: 'var(--dsw-alias-bg-layer-2)',
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 6,
      },
      primary: {
        height: 30,
        padding: '0 14px',
        fontSize: 13,
        cursor: 'pointer',
        color: '#fff',
        background: 'var(--dsw-alias-accent, #247bbf)',
        border: '1px solid transparent',
        borderRadius: 6,
      },
      list: { display: 'flex', flexDirection: 'column', gap: 8 },
      item: {
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '8px 10px',
        borderRadius: 8,
        background: 'var(--dsw-alias-bg-layer-1)',
      },
      itemMain: { display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 },
      mono: { fontSize: 12, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', color: 'var(--dsw-alias-label-tertiary)' },
      pluginRow: { display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' },
      pluginMain: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 },
      pluginName: { fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      pluginHint: {
        fontSize: 11,
        color: 'var(--dsw-alias-label-tertiary)',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      },
      notice: { fontSize: 12, lineHeight: 1.6, marginTop: 4 },
      divider: { height: 1, background: 'var(--dsw-alias-border-l2)', margin: '4px 0' },
    };

    function Icon(props) {
      return h(
        'svg',
        { viewBox: '0 0 16 16', width: (props && props.size) || 16, height: (props && props.size) || 16, 'aria-hidden': true, fill: 'none' },
        h('rect', { x: 2.5, y: 2.5, width: 11, height: 11, rx: 2.5, stroke: 'currentColor', strokeWidth: 1.3 }),
        h('path', { d: 'M8 5.5v5M5.5 8h5', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }),
      );
    }

    function Field(props) {
      return h('label', { style: S.field }, h('span', { style: S.label }, props.label), props.children);
    }

    /** 一行插件：启用开关 + 名字 + 排序/删除。 */
    function RowItem({ row, onToggle, onMove, onRemove }) {
      const conditional = row.conditional;
      return h(
        'div',
        { style: S.pluginRow },
        h('input', {
          type: 'checkbox',
          checked: conditional ? false : row.disabled !== true,
          disabled: conditional,
          title: conditional ? '这一行由条件表达式控制（如按平台自动禁用），插件不替你改' : '启用/禁用',
          onChange: () => onToggle(row),
        }),
        h(
          'div',
          { style: S.pluginMain },
          h('span', { style: S.pluginName, title: row.name || '' }, row.name || `（未命名：${row.id || '?'}）`),
          row.hint ? h('span', { style: S.pluginHint }, row.hint) : null,
        ),
        conditional ? h('span', { style: { ...S.mono } }, '条件行') : null,
        h('button', { type: 'button', style: S.button, onClick: () => onMove(row, -1) }, '↑'),
        h('button', { type: 'button', style: S.button, onClick: () => onMove(row, 1) }, '↓'),
        h('button', { type: 'button', style: S.button, onClick: () => onRemove(row) }, '删除'),
      );
    }

    function Panel() {
      const [data, setData] = useState({ loading: true, error: null, templates: [], created: [], pluginNames: [] });
      const [form, setForm] = useState({ id: '', name: '', description: '', template: '' });
      const [busy, setBusy] = useState(false);
      const [notice, setNotice] = useState(null);
      const [draft, setDraft] = useState(null);
      const [addForm, setAddForm] = useState({ name: '', id: '' });

      const load = useCallback(async () => {
        try {
          const body = await call('state');
          setData({
            loading: false,
            error: null,
            templates: body.templates,
            created: body.created,
            pluginNames: body.pluginNames || [],
          });
          setForm((current) => {
            if (current.template) return current;
            const usable = body.templates.find((row) => !row.broken);
            return usable ? { ...current, template: usable.id } : current;
          });
        } catch (error) {
          setData((current) => ({ ...current, loading: false, error: String(error.message || error) }));
        }
      }, []);

      useEffect(() => {
        load();
      }, [load]);

      const patch = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));

      const submit = async (event) => {
        event.preventDefault();
        setBusy(true);
        setNotice(null);
        try {
          const body = await call('create', { method: 'POST', body: JSON.stringify(form) });
          setNotice({ kind: 'ok', text: `已创建「${form.name}」(${form.id})。${body.hint || ''}` });
          setForm((current) => ({ id: '', name: '', description: '', template: current.template }));
          await load();
        } catch (error) {
          setNotice({ kind: 'err', text: String(error.message || error) });
        } finally {
          setBusy(false);
        }
      };

      const remove = async (id) => {
        setBusy(true);
        setNotice(null);
        try {
          await call('delete', { method: 'POST', body: JSON.stringify({ id }) });
          setNotice({ kind: 'ok', text: `已删除 ${id}。` });
          if (draft && draft.presetId === id) setDraft(null);
          await load();
        } catch (error) {
          setNotice({ kind: 'err', text: String(error.message || error) });
        } finally {
          setBusy(false);
        }
      };

      const startEdit = (preset) => {
        setNotice(null);
        setAddForm({ name: '', id: '' });
        setDraft({
          presetId: preset.id,
          name: preset.name,
          description: preset.description || '',
          persona: {
            prefix: preset.persona ? preset.persona.prefix : '',
            complete: preset.persona ? preset.persona.complete : undefined,
            includeRuntimeContext: preset.persona ? preset.persona.includeRuntimeContext : undefined,
            exists: Boolean(preset.persona),
          },
          personaTouched: false,
          rows: preset.rows.map((row) => ({ ...row })),
          ops: [],
        });
      };

      const editPatch = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.value }));

      const touchPersona = (event) =>
        setDraft((current) => ({
          ...current,
          personaTouched: true,
          persona: { ...current.persona, prefix: event.target.value },
        }));

      const toggle = (row) =>
        setDraft((current) => {
          const disabled = row.disabled !== true;
          const rows = current.rows.map((entry) => (entry.index === row.index ? { ...entry, disabled } : entry));
          return { ...current, rows, ops: [...current.ops, { op: 'toggle', index: row.index, disabled }] };
        });

      const move = (row, dir) =>
        setDraft((current) => {
          const target = row.index + dir;
          if (target < 0 || target >= current.rows.length) return current;
          const rows = current.rows.slice();
          const [moved] = rows.splice(row.index, 1);
          rows.splice(target, 0, moved);
          const reindexed = rows.map((entry, index) => ({ ...entry, index }));
          return { ...current, rows: reindexed, ops: [...current.ops, { op: 'move', index: row.index, dir }] };
        });

      const removeRow = (row) =>
        setDraft((current) => {
          const rows = current.rows.filter((entry) => entry.index !== row.index).map((entry, index) => ({ ...entry, index }));
          return { ...current, rows, ops: [...current.ops, { op: 'remove', index: row.index }] };
        });

      const addRow = () => {
        const name = addForm.name.trim();
        if (!name) return;
        const id = addForm.id.trim();
        setDraft((current) => ({
          ...current,
          rows: [
            ...current.rows,
            { index: current.rows.length, id: id || null, name, disabled: false, conditional: false },
          ],
          ops: [...current.ops, { op: 'add', name, id: id || undefined }],
        }));
        setAddForm({ name: '', id: '' });
      };

      const saveDraft = async () => {
        setBusy(true);
        setNotice(null);
        try {
          const payload = { presetId: draft.presetId, name: draft.name, description: draft.description, ops: draft.ops };
          if (draft.personaTouched) {
            payload.persona = {
              prefix: draft.persona.prefix,
              complete: draft.persona.complete,
              includeRuntimeContext: draft.persona.includeRuntimeContext,
            };
          }
          const body = await call('edit', { method: 'POST', body: JSON.stringify(payload) });
          setNotice({ kind: 'ok', text: `已保存 ${draft.presetId}。${body.hint || ''}` });
          setDraft(null);
          await load();
        } catch (error) {
          setNotice({ kind: 'err', text: String(error.message || error) });
        } finally {
          setBusy(false);
        }
      };

      const noticeColor = notice && notice.kind === 'err' ? 'var(--dsw-alias-label-error, #c0392b)' : 'var(--dsw-alias-label-secondary)';

      return h(
        'div',
        { style: S.host },
        h(
          'div',
          { style: S.page },
        h('h2', { style: S.title }, '新建预设'),
        h(
          'p',
          { style: S.hint },
          '选一个现成预设当模板（或空白），给它起个名字。建好后点「编辑」改人设、开关插件；最后到「设置 → Agent 预设」选中它，QQ 里也能用 /preset 切换。',
        ),
        data.loading ? h('p', { style: S.hint }, '读取中…') : null,
        data.error ? h('p', { style: { ...S.notice, color: noticeColor } }, data.error) : null,
        h(
          'form',
          { style: S.card, onSubmit: submit },
          h(
            'div',
            { style: S.row },
            h(Field, { label: 'id（小写字母开头）' }, h('input', {
              style: { ...S.input, width: 160 },
              value: form.id,
              placeholder: 'chat',
              onChange: patch('id'),
            })),
            h(Field, { label: '名称' }, h('input', {
              style: { ...S.input, width: 180 },
              value: form.name,
              placeholder: '闲聊',
              onChange: patch('name'),
            })),
            h(
              Field,
              { label: '模板' },
              h(
                'select',
                { style: { ...S.input, width: 200 }, value: form.template, onChange: patch('template') },
                [EMPTY_TEMPLATE, ...data.templates].map((row) =>
                  h('option', { key: row.id, value: row.id, disabled: Boolean(row.broken) }, row.broken ? `${row.name}（不可用）` : row.name),
                ),
              ),
            ),
          ),
          h(Field, { label: '描述（可选）' }, h('input', {
            style: { ...S.input, width: '100%' },
            value: form.description,
            placeholder: '给会话用的轻量预设',
            onChange: patch('description'),
          })),
          h(
            'div',
            { style: S.row },
            h('button', { type: 'submit', style: S.primary, disabled: busy }, busy ? '处理中…' : '创建预设'),
            h('span', { style: { ...S.notice, color: noticeColor } }, notice ? notice.text : '插件只管理自己创建的预设；内置预设不会被改动。'),
          ),
        ),
        draft
          ? h(
              'div',
              { style: S.card },
              h('h3', { style: { ...S.title, fontSize: 14 } }, `编辑 ${draft.presetId}`),
              h(
                'div',
                { style: S.row },
                h(Field, { label: '名称' }, h('input', {
                  style: { ...S.input, width: 180 },
                  value: draft.name,
                  onChange: editPatch('name'),
                })),
                h(Field, { label: '描述（可选）' }, h('input', {
                  style: { ...S.input, width: 320 },
                  value: draft.description,
                  onChange: editPatch('description'),
                })),
              ),
              h(
                Field,
                { label: '人设（这段文字会作为这个预设的 persona 前缀）' },
                h('textarea', {
                  style: S.textarea,
                  value: draft.persona.prefix,
                  placeholder: '例如：你是一名耐心的助教，回答问题先给结论再解释理由。',
                  onChange: touchPersona,
                }),
              ),
              h('div', { style: S.label }, `插件（${draft.rows.length}）`),
              draft.rows.length === 0
                ? h('p', { style: S.hint }, '还没有插件行。下面加一个，比如 @deepseek-ai/dsh-persona。')
                : h(
                    'div',
                    { style: S.list },
                    draft.rows.map((row) =>
                      h(RowItem, {
                        key: `${row.index}-${row.name || row.id || 'row'}`,
                        row,
                        onToggle: toggle,
                        onMove: move,
                        onRemove: removeRow,
                      }),
                    ),
                  ),
              h('div', { style: S.divider }),
              h(
                'div',
                { style: S.row },
                h(Field, { label: '插件名' }, h('input', {
                  style: { ...S.input, width: 320 },
                  value: addForm.name,
                  placeholder: '@deepseek-ai/dsh-tool-web',
                  list: 'preset-studio-plugin-names',
                  onChange: (event) => setAddForm((current) => ({ ...current, name: event.target.value })),
                })),
                h(Field, { label: '行 id（可选）' }, h('input', {
                  style: { ...S.input, width: 140 },
                  value: addForm.id,
                  placeholder: 'tool-web',
                  onChange: (event) => setAddForm((current) => ({ ...current, id: event.target.value })),
                })),
                h('button', { type: 'button', style: S.button, onClick: addRow }, '添加'),
                h('datalist', { id: 'preset-studio-plugin-names' }, data.pluginNames.map((name) => h('option', { key: name, value: name }))),
              ),
              h(
                'div',
                { style: S.row, marginTop: 4 },
                h('button', { type: 'button', style: S.primary, disabled: busy, onClick: saveDraft }, busy ? '保存中…' : '保存'),
                h('button', { type: 'button', style: S.button, disabled: busy, onClick: () => setDraft(null) }, '取消'),
                h('span', { style: { ...S.notice, color: noticeColor } }, notice ? notice.text : '改动先记在本地，点保存才写入并重载配置。'),
              ),
            )
          : null,
        h('h3', { style: { ...S.title, fontSize: 14 } }, '我创建的预设'),
        data.created.length === 0
          ? h('p', { style: S.hint }, '还没有。上面建一个试试。')
          : h(
              'div',
              { style: S.list },
              data.created.map((row) =>
                h(
                  'div',
                  { key: row.id, style: S.item },
                  h(
                    'div',
                    { style: S.itemMain },
                    h('span', null, `${row.name}（${row.id}）`),
                    h(
                      'span',
                      { style: S.mono },
                      `${row.rows.length} 个插件` +
                        (row.description ? ` · ${row.description}` : '') +
                        (row.registered === false ? ' · 等待配置重载' : '') +
                        (row.broken ? ` · ⚠ ${row.broken}` : ''),
                    ),
                  ),
                  h('button', { type: 'button', style: S.button, disabled: busy, onClick: () => startEdit(row) }, '编辑'),
                  h('button', { type: 'button', style: S.button, disabled: busy, onClick: () => remove(row.id) }, '删除'),
                ),
              ),
            ),
        ),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () => {
          const disposers = [
            ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 0, label: LABEL }, Icon),
            ctx.slots.register({ name: 'main', key: PANEL_ID }, Panel),
          ];
          return () => {
            for (const dispose of disposers) if (typeof dispose === 'function') dispose();
          };
        });
      },
    };
  },
});
