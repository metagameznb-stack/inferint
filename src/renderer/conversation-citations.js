(() => {
  'use strict';
  const element = (tag, text) => {const node = document.createElement(tag); if (text !== undefined) node.textContent = text; return node;};
  function open(source) {
    const dialog = element('dialog'); dialog.className = 'session-dialog memory-dialog';
    dialog.append(element('h2', source.title), element('p', 'Excerpt from an earlier ' + source.speaker + ' message in '+(source.crossConversation?'a selected earlier conversation':'this conversation')+'. This records what was said; it is not independent verification.'),
      element('p', 'Message hash: ' + source.sha256), element('pre', source.text));
    const close = element('button', 'Close'); close.onclick = () => dialog.remove(); dialog.append(close); document.body.append(dialog);
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
  }
  function citations(parent, {chat}) {
    if (!chat) return;
    const messages = new Map(chat.messages.map(m => [m.id, m]));
    for (const article of parent.matches?.('.message')?[parent]:parent.querySelectorAll('.message')) {
      const content = article.querySelector('.content'), message = messages.get(article.dataset.messageId);
      if (!content || !message?.grounding) continue;
      const allowed = new Map(message.grounding.sources.filter(s => s.kind === 'conversation' && (s.url.startsWith('inferint-conversation://message/' + chat.id + '/')||s.crossConversation===true)).map(s => [s.url, s]));
      const walker = document.createTreeWalker(content, 4), texts = []; let text;
      while ((text = walker.nextNode())) if (!text.parentElement?.closest('button')) texts.push(text);
      for (const node of texts) {
        const pattern = /inferint-conversation:\/\/message\/[a-f0-9-]{36}\/[a-f0-9-]{36}/g;
        let match, start = 0, replaced = false; const fragment = document.createDocumentFragment();
        while ((match = pattern.exec(node.textContent))) {
          const source = allowed.get(match[0]); if (!source) continue;
          fragment.append(document.createTextNode(node.textContent.slice(start, match.index)));
          const button = element('button', 'Read earlier ' + source.speaker + ' message'); button.onclick = () => open(source); fragment.append(button);
          start = pattern.lastIndex; replaced = true;
        }
        if (replaced) {fragment.append(document.createTextNode(node.textContent.slice(start))); node.replaceWith(fragment);}
      }
    }
  }
  window.InferintConversationCitations = {citations};
})();
