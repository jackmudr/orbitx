/**
 * OrbitX AI Reply Composer Integration (Content Script)
 * 在 X 回复弹窗与帖子详情页回复框中，于发送按钮左侧注入「✦ AI | ▾」拆分胶囊按钮：
 * - 左半区：一键按默认风格（智能匹配）生成回复文稿并安全写入输入框（绝不自动发送）
 * - 右半区：展开风格下拉菜单 + 临时自定义方向 + 引擎状态 + 设置入口
 * - 生成后旁侧提供「↻」换一条按钮，支持 Alt+G 快捷键；严格不破坏 X 原生与其他插件（如 BlueV）按钮。
 */
(() => {
  if (window.top !== window) return;

  const I18N = window.__orbitxI18n;
  const PROMPTS = window.__orbitxAiPrompts;
  if (!PROMPTS) return;

  const t = (key, params) => (I18N ? I18N.t(key, params) : key);
  const STORAGE_KEY_AI_CONFIG = 'orbitx_ai_config';
  const ATTR_WRAP = 'data-orbitx-ai-reply';
  const ATTR_INST = 'data-orbitx-ai-inst';
  const INSTANCE_ID = `ox_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const STATUS_RE = /^\/(?:i\/web|[a-z0-9_]+)\/status\/(\d+)(?:\/|$)/i;

  // 写入共享 DOM 标记：扩展重载注入新实例时，旧实例自动静默停用，杜绝新旧实例互抢插两份按钮
  if (document.documentElement) {
    document.documentElement.dataset.orbitxAiInst = INSTANCE_ID;
  }
  const isActiveInstance = () => !document.documentElement || document.documentElement.dataset.orbitxAiInst === INSTANCE_ID;

  let extensionEnabled = true;
  let aiConfig = PROMPTS.mergeAiConfig(null);
  let scanFrame = 0;
  let activeMenu = null;
  let activeToast = null;

  const composerState = new WeakMap(); // submitBtn -> { busy, lastStyle, lastCustomHint, lastText }

  function createEl(tag, props = {}, children = []) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'className') el.className = v;
      else if (k === 'text') el.textContent = String(v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children) {
      if (c == null || c === false) continue;
      el.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  function createSparkIcon() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('aria-hidden', 'true');
    const p1 = document.createElementNS(SVG_NS, 'path');
    p1.setAttribute('d', 'M12 2l2.1 6.2L20 10.3l-5.9 2.1L12 18.6l-2.1-6.2L4 10.3l5.9-2.1L12 2z');
    p1.setAttribute('fill', 'currentColor');
    const p2 = document.createElementNS(SVG_NS, 'path');
    p2.setAttribute('d', 'M19 15l.9 2.5 2.5.9-2.5.9-.9 2.5-.9-2.5-2.5-.9 2.5-.9.9-2.5z');
    p2.setAttribute('fill', 'currentColor');
    p2.setAttribute('opacity', '0.78');
    svg.append(p1, p2);
    return svg;
  }

  function isDarkPage() {
    const bg = getComputedStyle(document.body).backgroundColor || '';
    const m = bg.match(/[\d.]+/g);
    if (m && m.length >= 3 && (m.length < 4 || Number(m[3]) >= 0.5)) {
      return 0.299 * Number(m[0]) + 0.587 * Number(m[1]) + 0.114 * Number(m[2]) < 128;
    }
    return matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function detectMyHandle(composerContainer = null) {
    // 1. 优先从回复框左侧当前登录用户自己的头像容器读取（最精准）
    if (composerContainer) {
      const myAvatar = composerContainer.querySelector('[data-testid="tweetTextarea_0"]')?.closest('div')?.parentElement?.parentElement?.querySelector('[data-testid^="UserAvatar-Container-"]');
      const avatarAttr = myAvatar?.getAttribute('data-testid') || '';
      const m0 = avatarAttr.match(/^UserAvatar-Container-([A-Za-z0-9_]{1,15})$/);
      if (m0) return m0[1].toLowerCase();
    }
    const link =
      document.querySelector('a[data-testid="AppTabBar_Profile_Link"]') ||
      document.querySelector('a[data-testid*="Profile_Link" i]');
    const href = link?.getAttribute('href') || '';
    const m1 = href.match(/^\/([A-Za-z0-9_]{1,15})(?:\/|$)/);
    if (m1) return m1[1].toLowerCase();
    const switcher = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]');
    const m2 = switcher?.textContent?.match(/@([A-Za-z0-9_]{1,15})/);
    if (m2) return m2[1].toLowerCase();
    const swAvatar = switcher?.querySelector('[data-testid^="UserAvatar-Container-"]')?.getAttribute('data-testid') || '';
    const m3 = swAvatar.match(/^UserAvatar-Container-([A-Za-z0-9_]{1,15})$/);
    return m3 ? m3[1].toLowerCase() : '';
  }

  // 查找当前发送按钮所属的编辑器容器
  function findComposerContainer(submitBtn) {
    const dialog = submitBtn.closest('[role="dialog"]');
    if (dialog && dialog.querySelector('[data-testid="tweetTextarea_0"]')) return dialog;
    let cur = submitBtn.parentElement;
    for (let depth = 0; depth < 8 && cur && cur !== document.body; depth++) {
      if (cur.querySelector('[data-testid="tweetTextarea_0"]')) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  // 仅在回复语境（回复弹窗或帖子详情页回复框）展示 AI 按钮，避免打扰发主帖
  function isReplyComposer(submitBtn, container) {
    if (!container) return false;
    const isDialog = Boolean(submitBtn.closest('[role="dialog"]'));
    if (isDialog) {
      if (container.querySelector('article[data-testid="tweet"]')) return true;
      if (container.querySelector('[data-testid="tweetText"]')) return true;
      if (/(?:Replying to|回复|回覆|返信先|님에게 보내는 답글|En respuesta a|En réponse à)/i.test(container.textContent || '')) {
        return true;
      }
      return false;
    }
    if (STATUS_RE.test(location.pathname)) return true;
    const text = container.textContent || '';
    return /(?:Replying to|回复\s*@|回覆\s*@|返信先)/i.test(text);
  }

  function extractArticleInfo(article) {
    if (!article) return null;
    const textNodes = [...article.querySelectorAll('[data-testid="tweetText"]')].filter(
      (n) => !n.closest('[data-testid="quoteTweet"]')
    );
    const text = textNodes.map((n) => n.innerText || n.textContent || '').join('\n').trim();
    const quoteNode = article.querySelector('[data-testid="quoteTweet"] [data-testid="tweetText"]');
    const quoteText = quoteNode ? (quoteNode.innerText || quoteNode.textContent || '').trim() : '';

    let authorName = '';
    let handle = '';
    const userNameBox = article.querySelector('[data-testid="User-Name"]');
    if (userNameBox) {
      const spans = [...userNameBox.querySelectorAll('span')].map((s) => s.textContent?.trim()).filter(Boolean);
      const handleToken = spans.find((s) => /^@[A-Za-z0-9_]{1,15}$/.test(s));
      if (handleToken) handle = handleToken.slice(1);
      authorName = spans.find((s) => !s.startsWith('@') && s !== '·') || '';
    }
    if (!handle) {
      const m = (article.textContent || '').match(/@([A-Za-z0-9_]{1,15})/);
      if (m) handle = m[1];
    }
    return { text, quoteText, authorName, handle };
  }

  // 从背景帖子详情页抓取当前聚焦主帖及其上层父帖（兼容打开回复弹窗后路由切换为 /compose/post 的情况）
  function extractFocalPostFromMain() {
    const main = document.querySelector('main');
    if (!main) return { focal: null, parent: null };
    const mainArticles = [...main.querySelectorAll('article[data-testid="tweet"]')];
    if (mainArticles.length === 0) return { focal: null, parent: null };

    let focalIdx = -1;
    const statusId = location.pathname.match(STATUS_RE)?.[1];
    if (statusId) {
      focalIdx = mainArticles.findIndex((art) =>
        [...art.querySelectorAll('a[href*="/status/"]')].some((a) => a.pathname.includes(`/status/${statusId}`))
      );
    }

    // 关键兜底：当弹窗把 URL 切到 /compose/post 时，详情页主帖一定紧贴在内嵌回复框（tweetButtonInline）的上方
    // 而首页时间线发帖框上方没有任何 article，因此绝不会误抓首页无关推文
    if (focalIdx === -1) {
      const inlineBtn = main.querySelector('[data-testid="tweetButtonInline"]');
      if (inlineBtn) {
        for (let i = mainArticles.length - 1; i >= 0; i--) {
          if (inlineBtn.compareDocumentPosition(mainArticles[i]) & Node.DOCUMENT_POSITION_PRECEDING) {
            focalIdx = i;
            break;
          }
        }
      }
    }

    if (focalIdx === -1 && STATUS_RE.test(location.pathname)) {
      focalIdx = 0;
    }
    if (focalIdx === -1) return { focal: null, parent: null };

    const focal = extractArticleInfo(mainArticles[focalIdx]);
    const parent = focalIdx > 0 ? extractArticleInfo(mainArticles[focalIdx - 1]) : null;
    return { focal, parent };
  }

  function extractReplyContext(submitBtn, container) {
    let targetText = '';
    let parentText = '';
    let parentAuthorName = '';
    let parentHandle = '';
    let targetAuthorName = '';
    let targetHandle = '';

    const dialog = submitBtn.closest('[role="dialog"]');
    if (dialog) {
      const articles = [...dialog.querySelectorAll('article[data-testid="tweet"]')];
      if (articles.length > 0) {
        const last = extractArticleInfo(articles[articles.length - 1]);
        if (last) {
          targetText = last.text;
          targetAuthorName = last.authorName;
          targetHandle = last.handle;
          parentText = last.quoteText;
        }
        if (articles.length > 1) {
          const prev = extractArticleInfo(articles[articles.length - 2]);
          if (prev?.text) {
            parentText = prev.text;
            parentAuthorName = prev.authorName;
            parentHandle = prev.handle;
          }
        }
      } else {
        // 新版 X 回复弹窗有时不包 article，直接展示 tweetText 与 "回复 @handle"
        const txtNodes = [...dialog.querySelectorAll('[data-testid="tweetText"]')];
        if (txtNodes.length > 0) {
          targetText = txtNodes.map((n) => n.innerText || n.textContent || '').join('\n').trim();
        }
        const replyLink = [...dialog.querySelectorAll('a[href^="/"]')].find((a) => /^@[A-Za-z0-9_]{1,15}$/.test(a.textContent?.trim() || ''));
        if (replyLink) targetHandle = replyLink.textContent.trim().slice(1);
        const nameBox = dialog.querySelector('[data-testid="User-Name"]');
        if (nameBox) {
          const spans = [...nameBox.querySelectorAll('span')].map((s) => s.textContent?.trim()).filter(Boolean);
          targetAuthorName = spans.find((s) => !s.startsWith('@') && s !== '·') || '';
        }
      }

      // 关键：在帖子详情页里点评论弹出回复框时（即使 URL 已切到 /compose/post），
      // 弹窗内只有被回评论，必须把背景页面里的聚焦主帖抓出来作为上文！
      if (!parentText) {
        const { focal, parent } = extractFocalPostFromMain();
        const isSameAsFocal =
          focal &&
          focal.text &&
          targetText &&
          focal.text.trim() === targetText.trim() &&
          (!focal.handle || !targetHandle || focal.handle.toLowerCase() === targetHandle.toLowerCase());
        if (focal?.text && !isSameAsFocal) {
          parentText = focal.text;
          parentAuthorName = focal.authorName || '';
          parentHandle = focal.handle || '';
        } else if (parent?.text) {
          parentText = parent.text;
          parentAuthorName = parent.authorName || '';
          parentHandle = parent.handle || '';
        }
      }
    } else {
      // 帖子详情页内嵌回复框：取页面主帖（聚焦帖）及可能的父帖
      const { focal, parent } = extractFocalPostFromMain();
      if (focal) {
        targetText = focal.text;
        targetAuthorName = focal.authorName;
        targetHandle = focal.handle;
        parentText = focal.quoteText;
      }
      if (parent?.text) {
        parentText = parent.text;
        parentAuthorName = parent.authorName || '';
        parentHandle = parent.handle || '';
      }
    }

    const myHandle = detectMyHandle(container);
    const urlAuthorMatch = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\/\d+/i);
    const urlAuthor = urlAuthorMatch ? urlAuthorMatch[1].toLowerCase() : '';
    const isTargetMe = Boolean(myHandle && targetHandle && myHandle === targetHandle.toLowerCase());
    const isParentMe = Boolean(myHandle && parentHandle && myHandle === parentHandle.toLowerCase());
    const isUnderMyStatusUrl = Boolean(myHandle && urlAuthor && myHandle === urlAuthor);

    // 区分：1) 别人在我发的帖下留言，我是原帖楼主回对方；2) 我在给自己主帖续评
    const isReplyingCommentOnMyPost = !isTargetMe && (isParentMe || isUnderMyStatusUrl);
    const isOwnPost = isReplyingCommentOnMyPost || isTargetMe;

    return {
      myHandle,
      targetText,
      parentText,
      parentAuthorName,
      parentHandle,
      targetAuthorName,
      targetHandle,
      isOwnPost,
      isReplyingCommentOnMyPost,
      isSelfThread: isTargetMe,
    };
  }

  function waitForReactCommit(ms = 45) {
    return new Promise((resolve) => {
      requestAnimationFrame(() => setTimeout(resolve, ms));
    });
  }

  function readEditorText(editor) {
    return String(editor.innerText || editor.textContent || '')
      .replace(/\u200b/g, '')
      .trim();
  }

  // 安全写入 X 回复输入框（兼容 Draft.js / Lexical 异步渲染，严防 paste + insertText 双重写入，绝不自动点击发送）
  async function fillComposerText(container, text) {
    const editor =
      container.querySelector('[data-testid="tweetTextarea_0"][contenteditable="true"]') ||
      container.querySelector('[data-testid="tweetTextarea_0"] [contenteditable="true"]') ||
      container.querySelector('[role="textbox"][contenteditable="true"]');
    if (!editor) return false;

    const target = String(text || '').trim();
    if (!target) return false;

    editor.focus();
    // 优先用原生 selectAll 同步 Draft.js 内部选区（避免重写时把新文案拼到旧文案后面）
    try {
      const existing = readEditorText(editor);
      if (existing) document.execCommand('selectAll', false, null);
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(editor);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch {}

    // 1. 优先模拟粘贴事件；React/Draft.js 为异步提交 DOM，必须等渲染帧确认后再决定是否兜底，绝不同步二次插入！
    let handledByPaste = false;
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', target);
      const pasteEvt = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt,
      });
      editor.dispatchEvent(pasteEvt);
      // Draft.js / Lexical 接管粘贴后会立即调用 preventDefault()，再异步把文本提交到 DOM
      if (pasteEvt.defaultPrevented) {
        handledByPaste = true;
        await waitForReactCommit(60);
        if (readEditorText(editor).includes(target)) return true;
        // 若 React 仍在排队，多等一帧再复查，避免误判为空而触发双重写入
        await waitForReactCommit(120);
        if (readEditorText(editor).includes(target)) return true;
      } else if (readEditorText(editor).includes(target)) {
        return true;
      }
    } catch {}

    // 如果 paste 事件已被编辑器明确接管且输入框已经出现非空内容，不再二次注入
    if (handledByPaste && readEditorText(editor).length > 0) return true;

    // 2. 兜底：使用 insertText（仅在 paste 未生效时执行）
    try {
      editor.focus();
      if (readEditorText(editor)) document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, target);
      await waitForReactCommit(40);
      if (readEditorText(editor).includes(target)) return true;
    } catch {}

    // 3. 最终兜底
    editor.textContent = target;
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: target }));
    return true;
  }

  function closeMenu() {
    if (activeMenu) {
      activeMenu.remove();
      activeMenu = null;
    }
  }

  function closeToast() {
    if (activeToast) {
      activeToast.remove();
      activeToast = null;
    }
  }

  function showToast(anchorEl, message, { isError = false, showSettingsBtn = false } = {}) {
    closeToast();
    const dark = isDarkPage();
    const toast = createEl('div', {
      className: `ox-ai-toast${dark ? ' ox-dark' : ''}${isError ? ' err' : ''}`,
    }, [
      createEl('span', { className: 'ox-ai-toast-msg', text: message }),
      showSettingsBtn
        ? createEl('button', {
            type: 'button',
            className: 'ox-ai-toast-btn',
            text: t('aiOpenSettings'),
            onClick: (e) => {
              e.stopPropagation();
              closeToast();
              chrome.runtime.sendMessage({ cmd: 'OPEN_AI_OPTIONS' }).catch(() => {});
            },
          })
        : null,
    ]);
    document.body.append(toast);
    activeToast = toast;

    const rect = anchorEl.getBoundingClientRect();
    const tw = toast.offsetWidth;
    const th = toast.offsetHeight;
    const left = Math.max(10, Math.min(window.innerWidth - tw - 10, rect.right - tw));
    let top = rect.top - th - 8;
    if (top < 10) top = rect.bottom + 8;
    toast.style.left = `${left}px`;
    toast.style.top = `${top}px`;

    const duration = isError ? 6500 : 2800;
    setTimeout(() => {
      if (activeToast === toast) closeToast();
    }, duration);
  }

  function formatErrorMessage(resp) {
    if (!resp) return t('aiErrUnknown');
    if (resp.code === 'PERMISSION_REQUIRED') return t('aiErrPermission', { origin: resp.origin || '' });
    if (resp.code === 'MISSING_API_KEY') return t('aiErrNoKey');
    if (resp.code === 'BRIDGE_OFFLINE') return t('aiErrBridgeOffline');
    if (resp.code === 'INVALID_TOKEN') return t('aiErrInvalidToken');
    return resp.error || t('aiErrUnknown');
  }

  async function triggerGenerate(submitBtn, container, wrapEl, { styleId = 'auto', customHint = '', isRetry = false } = {}) {
    let st = composerState.get(submitBtn);
    if (!st) {
      st = { busy: false, lastStyle: 'auto', lastCustomHint: '', lastText: '' };
      composerState.set(submitBtn, st);
    }
    if (st.busy) return;

    closeMenu();
    const context = extractReplyContext(submitBtn, container);
    const avoidReply = isRetry ? st.lastText : '';

    st.busy = true;
    st.lastStyle = styleId;
    st.lastCustomHint = customHint;
    wrapEl.classList.add('loading');
    const mainBtn = wrapEl.querySelector('.ox-ai-main');
    const retryBtn = wrapEl.querySelector('.ox-ai-retry');
    const dropBtn = wrapEl.querySelector('.ox-ai-drop');
    if (mainBtn) mainBtn.disabled = true;
    if (dropBtn) dropBtn.disabled = true;
    if (retryBtn) retryBtn.disabled = true;

    try {
      const resp = await chrome.runtime.sendMessage({
        cmd: 'AI_GENERATE_REPLY',
        payload: { context, styleId, customHint, avoidReply },
      });
      if (!resp?.ok || !resp.text) {
        const needsConfig = ['PERMISSION_REQUIRED', 'MISSING_API_KEY', 'BRIDGE_OFFLINE', 'INVALID_TOKEN'].includes(resp?.code);
        showToast(wrapEl, formatErrorMessage(resp), { isError: true, showSettingsBtn: needsConfig });
        return;
      }
      st.lastText = resp.text;
      await fillComposerText(container, resp.text);
      if (retryBtn) retryBtn.hidden = false;
      const ms = resp.elapsedMs ? `${(resp.elapsedMs / 1000).toFixed(1)}s` : '';
      const badge = resp.provider === 'cli'
        ? `CLI${resp.warm ? '⚡' : ''} ${ms}`
        : `Gemini ${ms}`;
      showToast(wrapEl, t('aiGeneratedToast', { info: badge.trim() }));
    } catch (err) {
      showToast(wrapEl, err?.message || t('aiErrUnknown'), { isError: true, showSettingsBtn: true });
    } finally {
      st.busy = false;
      wrapEl.classList.remove('loading');
      if (mainBtn) mainBtn.disabled = false;
      if (dropBtn) dropBtn.disabled = false;
      if (retryBtn) retryBtn.disabled = false;
    }
  }

  function openStyleMenu(anchorEl, submitBtn, container, wrapEl) {
    if (activeMenu && activeMenu.__owner === wrapEl) {
      closeMenu();
      return;
    }
    closeMenu();
    closeToast();

    const dark = isDarkPage();
    const activeModel = PROMPTS.resolveActiveModel(aiConfig);
    const level = aiConfig.provider === 'cli' ? aiConfig.cli.effort : aiConfig.google.thinkingLevel;
    const engineTag = `${aiConfig.provider === 'cli' ? 'AGY CLI' : 'Gemini'} · ${activeModel} (${level})`;

    const customInput = createEl('input', {
      type: 'text',
      className: 'ox-ai-custom-input',
      placeholder: t('aiCustomHintPlaceholder'),
      onKeydown: (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const val = customInput.value.trim();
          triggerGenerate(submitBtn, container, wrapEl, { styleId: 'auto', customHint: val });
        }
      },
    });

    const styleButtons = PROMPTS.REPLY_STYLES.map((item) => {
      const children = [createEl('div', { className: 'ox-ai-item-title', text: t(item.i18nKey) })];
      if (item.descKey) {
        children.push(createEl('div', { className: 'ox-ai-item-desc', text: t(item.descKey) }));
      }
      return createEl(
        'button',
        {
          type: 'button',
          className: `ox-ai-item${item.id === 'auto' ? ' pri' : ''}`,
          onClick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            triggerGenerate(submitBtn, container, wrapEl, {
              styleId: item.id,
              customHint: customInput.value.trim(),
            });
          },
        },
        children
      );
    });

    const menu = createEl('div', { className: `ox-ai-menu${dark ? ' ox-dark' : ''}` }, [
      createEl('div', { className: 'ox-ai-menu-list' }, styleButtons),
      createEl('div', { className: 'ox-ai-menu-custom' }, [customInput]),
      createEl('div', { className: 'ox-ai-menu-foot' }, [
        createEl('span', { className: 'ox-ai-engine-tag', text: engineTag, title: engineTag }),
        createEl('button', {
          type: 'button',
          className: 'ox-ai-cfg-link',
          text: `⚙ ${t('aiSettingsShort')}`,
          onClick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            closeMenu();
            chrome.runtime.sendMessage({ cmd: 'OPEN_AI_OPTIONS' }).catch(() => {});
          },
        }),
      ]),
    ]);

    menu.__owner = wrapEl;
    document.body.append(menu);
    activeMenu = menu;

    const rect = anchorEl.getBoundingClientRect();
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    const left = Math.max(10, Math.min(window.innerWidth - mw - 10, rect.right - mw));
    let top = rect.bottom + 6;
    if (top + mh > window.innerHeight - 10) {
      top = Math.max(10, rect.top - mh - 6);
    }
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }

  function createSplitWidget(submitBtn, container) {
    const dark = isDarkPage();
    const wrap = createEl('div', {
      [ATTR_WRAP]: '1',
      [ATTR_INST]: INSTANCE_ID,
      className: `ox-ai-split${dark ? ' ox-dark' : ''}`,
    });

    const mainBtn = createEl(
      'button',
      {
        type: 'button',
        className: 'ox-ai-main',
        title: t('aiQuickBtnTitle'),
        onClick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          triggerGenerate(submitBtn, container, wrap, { styleId: 'auto' });
        },
      },
      [createSparkIcon(), createEl('span', { className: 'ox-ai-label', text: 'AI' })]
    );

    const dropBtn = createEl('button', {
      type: 'button',
      className: 'ox-ai-drop',
      title: t('aiMenuBtnTitle'),
      'aria-label': t('aiMenuBtnTitle'),
      text: '▾',
      onClick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        openStyleMenu(wrap, submitBtn, container, wrap);
      },
    });

    const retryBtn = createEl('button', {
      type: 'button',
      className: 'ox-ai-retry',
      hidden: true,
      title: t('aiRetryBtnTitle'),
      'aria-label': t('aiRetryBtnTitle'),
      text: '↻',
      onClick: (e) => {
        e.preventDefault();
        e.stopPropagation();
        const st = composerState.get(submitBtn);
        triggerGenerate(submitBtn, container, wrap, {
          styleId: st?.lastStyle || 'auto',
          customHint: st?.lastCustomHint || '',
          isRetry: true,
        });
      },
    });

    wrap.append(retryBtn, mainBtn, dropBtn);
    return wrap;
  }

  function removeAllWidgets() {
    closeMenu();
    closeToast();
    document.querySelectorAll(`[${ATTR_WRAP}]`).forEach((node) => node.remove());
  }

  // 找到发送按钮所在的横向行容器与锚点，避免插入到纵向 column 包裹盒内把「回复」按钮挤到下一行
  function resolveInsertAnchor(submitBtn) {
    let anchor = submitBtn;
    let parent = submitBtn.parentElement;
    for (let depth = 0; depth < 3 && parent; depth++) {
      const style = getComputedStyle(parent);
      const isRowFlex =
        (style.display === 'flex' || style.display === 'inline-flex') &&
        !style.flexDirection.startsWith('column');
      if (isRowFlex) {
        return { parent, anchor };
      }
      anchor = parent;
      parent = parent.parentElement;
    }
    return { parent: submitBtn.parentElement, anchor: submitBtn };
  }

  function scanComposers() {
    scanFrame = 0;
    if (!isActiveInstance()) {
      observer.disconnect();
      return;
    }
    if (!extensionEnabled || !aiConfig.enabled) {
      removeAllWidgets();
      return;
    }
    const dark = isDarkPage();
    const seenContainers = new Set();
    const buttons = document.querySelectorAll('[data-testid="tweetButton"], [data-testid="tweetButtonInline"]');
    for (const submitBtn of buttons) {
      const container = findComposerContainer(submitBtn);
      if (!isReplyComposer(submitBtn, container)) continue;
      if (seenContainers.has(container)) continue;
      seenContainers.add(container);

      const { parent, anchor } = resolveInsertAnchor(submitBtn);
      if (!parent || !anchor) continue;

      // 严格以整个回复框容器为边界做去重：清除任何多余节点或扩展重载残留的旧实例按钮
      const existingAll = [...container.querySelectorAll(`[${ATTR_WRAP}]`)];
      let widget = null;
      for (const node of existingAll) {
        if (!widget && node.getAttribute(ATTR_INST) === INSTANCE_ID) {
          widget = node;
        } else {
          node.remove();
        }
      }

      if (!widget) {
        widget = createSplitWidget(submitBtn, container);
        anchor.before(widget);
      } else {
        widget.classList.toggle('ox-dark', dark);
        // 若 X 或其他插件重排了 DOM 导致位置偏离，直接移动已有节点而不是新建第二份
        if (widget.parentElement !== parent || widget.nextElementSibling !== anchor) {
          anchor.before(widget);
        }
      }
    }
  }

  function scheduleScan() {
    if (!extensionEnabled || !aiConfig.enabled) return;
    if (!scanFrame) scanFrame = requestAnimationFrame(scanComposers);
  }

  // 全局点击空白处关闭菜单，支持 Alt+G 快捷触发当前聚焦的回复框
  document.addEventListener('click', (e) => {
    if (activeMenu && !activeMenu.contains(e.target) && !e.target.closest?.(`[${ATTR_WRAP}]`)) {
      closeMenu();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (!isActiveInstance()) return;
    if (e.key === 'Escape') {
      closeMenu();
      return;
    }
    if (!extensionEnabled || !aiConfig.enabled) return;
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'g') {
      const active = document.activeElement;
      const box = active?.closest?.('[role="dialog"]') || active?.closest?.('main');
      const submitBtn = box?.querySelector?.('[data-testid="tweetButton"], [data-testid="tweetButtonInline"]');
      const container = submitBtn ? findComposerContainer(submitBtn) : null;
      const wrap = container?.querySelector?.(`[${ATTR_WRAP}][${ATTR_INST}="${INSTANCE_ID}"]`);
      if (submitBtn && wrap && container) {
        e.preventDefault();
        triggerGenerate(submitBtn, container, wrap, { styleId: 'auto' });
      }
    }
  });

  const observer = new MutationObserver((records) => {
    if (!isActiveInstance()) {
      observer.disconnect();
      return;
    }
    if (!extensionEnabled || !aiConfig.enabled) return;
    if (records.some((r) => r.addedNodes.length > 0)) scheduleScan();
  });

  function syncRunningState() {
    if (!isActiveInstance()) {
      observer.disconnect();
      return;
    }
    if (extensionEnabled && aiConfig.enabled) {
      observer.observe(document.body, { childList: true, subtree: true });
      scheduleScan();
    } else {
      observer.disconnect();
      if (scanFrame) cancelAnimationFrame(scanFrame);
      scanFrame = 0;
      removeAllWidgets();
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.orbitx_enabled) {
      extensionEnabled = changes.orbitx_enabled.newValue !== false;
      syncRunningState();
    }
    if (changes[STORAGE_KEY_AI_CONFIG]) {
      aiConfig = PROMPTS.mergeAiConfig(changes[STORAGE_KEY_AI_CONFIG].newValue);
      syncRunningState();
    }
  });

  chrome.storage.local.get(['orbitx_enabled', STORAGE_KEY_AI_CONFIG]).then((res) => {
    extensionEnabled = res.orbitx_enabled !== false;
    aiConfig = PROMPTS.mergeAiConfig(res[STORAGE_KEY_AI_CONFIG]);
    syncRunningState();
  });
})();
