// 전용 알림 봇으로 받은 버튼·메시지를 처리해 alerts.json 을 고친다.
// 네트워크는 api 함수(텔레그램 호출)로만 쓰고, 토큰은 모른다 — 폴링·토큰은 scheduler/kids-yeyak-settings-bot.mjs.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadRulesDoc, saveRulesDoc, loadPrograms, newRule, toggleValue, setList, setAge, toggleFlag, setEnabled, parseWords,
  mainView, ruleView, pickView, askDeleteView, wordPrompt,
} from './alert-rules.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const RULES = path.join(root, 'alerts.json');
const PROGRAMS = path.join(root, 'site', 'data', 'programs.json');
const HTML = { parse_mode: 'HTML', disable_web_page_preview: true };

/**
 * @param {{api:(method:string,payload:object)=>Promise<any>, chatId:string|number, rulesPath?:string, programsPath?:string, now?:()=>number, log?:(m:string)=>void}} o
 */
export function createBot({ api, chatId, rulesPath = RULES, programsPath = PROGRAMS, now = Date.now, log = () => {} }) {
  chatId = String(chatId);
  const pending = new Map(); // 안내 메시지 id → { id, field, viewMsg }  (재시작하면 사라짐 — 다시 누르면 됨)

  const load = () => loadRulesDoc(rulesPath);
  const programs = () => loadPrograms(programsPath);
  const find = (doc, id) => doc.rules.find((r) => r.id === id);

  async function show(chat, messageId, view) {
    try {
      await api('editMessageText', { chat_id: chat, message_id: messageId, ...view, ...HTML });
    } catch (e) {
      if (!/not modified/i.test(e.message)) throw e;
    }
  }
  const answer = (id, text) => api('answerCallbackQuery', { callback_query_id: id, ...(text ? { text } : {}) }).catch(() => {});

  async function sendMain(chat) {
    const doc = load();
    saveIfNew(doc);
    await api('sendMessage', { chat_id: chat, ...mainView(doc.rules, programs(), now()), ...HTML });
  }
  // 옛 파일에 id 가 없던 규칙은 처음 열 때 id 를 붙여 저장한다(버튼이 규칙을 가리킬 수 있게)
  function saveIfNew(doc) {
    try { saveRulesDoc(rulesPath, doc); } catch (e) { log(`저장 실패: ${e.message}`); }
  }

  async function handleCallback(q) {
    const chat = String(q.message?.chat?.id ?? '');
    const messageId = q.message?.message_id;
    if (chat !== chatId || !messageId) { await answer(q.id, '이 대화에서는 바꿀 수 없어요.'); return; }
    const [act, id, a, b] = String(q.data ?? '').split(':');
    const doc = load();
    const rule = id ? find(doc, id) : null;
    const view = (r, note) => ruleView(r, programs(), now(), note);
    const save = () => saveRulesDoc(rulesPath, doc);
    try {
      if (act === 'm') { await answer(q.id); await show(chat, messageId, mainView(doc.rules, programs(), now())); return; }
      if (act === 'new') {
        const r = newRule(doc.rules); save();
        await answer(q.id, '새 조건을 만들었어요. 조건을 골라 주세요.');
        await show(chat, messageId, view(r)); log(`새 조건 ${r.id}`); return;
      }
      if (!rule) { await answer(q.id, '이미 없는 조건이에요.'); await show(chat, messageId, mainView(doc.rules, programs(), now())); return; }

      switch (act) {
        case 'o': await answer(q.id); await show(chat, messageId, view(rule)); return;
        case 'p':
          if (!['gu', 'kinds', 'src', 'age'].includes(a)) { await answer(q.id); return; }
          await answer(q.id); await show(chat, messageId, pickView(rule, a, programs(), now())); return;
        case 'v': {
          if (!['gu', 'kinds', 'src'].includes(a) || !toggleValue(rule, a, Number(b))) { await answer(q.id, '알 수 없는 항목이에요.'); return; }
          save(); await answer(q.id); await show(chat, messageId, pickView(rule, a, programs(), now())); log(`${rule.id} ${a} 변경`); return;
        }
        case 'c': {
          if (!['gu', 'kinds', 'src'].includes(a)) { await answer(q.id); return; }
          setList(rule, a, []); save(); await answer(q.id, '지웠어요.'); await show(chat, messageId, pickView(rule, a, programs(), now())); return; }
        case 'a': {
          setAge(rule, a === 'x' ? null : Number(a)); save();
          await answer(q.id); await show(chat, messageId, pickView(rule, 'age', programs(), now())); return;
        }
        case 't': {
          if (!toggleFlag(rule, a)) { await answer(q.id, '알 수 없는 항목이에요.'); return; }
          save(); await answer(q.id); await show(chat, messageId, view(rule)); return;
        }
        case 'on': {
          const want = !!rule.off;
          if (!setEnabled(rule, want)) { await answer(q.id, '조건을 하나 이상 고른 뒤에 켤 수 있어요.'); return; }
          save();
          await answer(q.id, want ? '켰어요.' : '껐어요.');
          await show(chat, messageId, view(rule, want ? '다음 수집부터 목록에 처음 등장하는 프로그램 중 조건에 맞는 것을 신규 알림으로 받아요. 이미 본 프로그램은 다시 보내지 않아요. 접수 시작 전 알림은 별도로 받을 수 있어요.' : ''));
          log(`${rule.id} ${want ? '켬' : '끔'}`); return;
        }
        case 'w': {
          if (!wordPrompt[a]) { await answer(q.id); return; }
          await answer(q.id);
          const sent = await api('sendMessage', {
            chat_id: chat, text: wordPrompt[a] ?? '', ...HTML,
            reply_markup: { force_reply: true, input_field_placeholder: a === 'name' ? '조건 이름' : '낱말, 낱말' },
          });
          if (sent?.message_id) pending.set(sent.message_id, { id, field: a, viewMsg: messageId });
          return;
        }
        case 'x': await answer(q.id); await show(chat, messageId, askDeleteView(rule)); return;
        case 'xx': {
          doc.rules = doc.rules.filter((r) => r.id !== id); save();
          await answer(q.id, '지웠어요.'); await show(chat, messageId, mainView(doc.rules, programs(), now())); log(`${id} 삭제`); return;
        }
        default: await answer(q.id);
      }
    } catch (e) {
      log(`버튼 처리 실패(${act}): ${e.message}`);
      await answer(q.id, '처리하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
    }
  }

  async function handleMessage(m) {
    const chat = String(m.chat?.id ?? '');
    if (chat !== chatId) return; // 설정한 본인 대화방 말고는 무시
    const text = (m.text ?? '').trim();
    if (!text) return;
    const replied = m.reply_to_message?.message_id;
    const p = replied != null ? pending.get(replied) : null;
    if (p) {
      pending.delete(replied);
      const doc = load();
      const rule = find(doc, p.id);
      if (!rule) { await api('sendMessage', { chat_id: chat, text: '그 조건은 이미 없어요.' }); return; }
      if (p.field === 'name') {
        const name = text.slice(0, 30);
        if (!name) return;
        rule.name = name;
      } else {
        setList(rule, p.field, parseWords(text));
      }
      saveRulesDoc(rulesPath, doc);
      log(`${rule.id} ${p.field} 변경`);
      await show(chat, p.viewMsg, ruleView(rule, programs(), now())).catch(() => {});
      // 안내·답장 메시지는 화면이 어지럽지 않게 지운다(실패해도 상관없음)
      await api('deleteMessage', { chat_id: chat, message_id: replied }).catch(() => {});
      await api('deleteMessage', { chat_id: chat, message_id: m.message_id }).catch(() => {});
      return;
    }
    if (/^\/(start|rules|settings)\b/.test(text) || /^(조건|설정|알림)/.test(text)) await sendMain(chat);
  }

  async function handleUpdate(u) {
    if (u.callback_query) return handleCallback(u.callback_query);
    if (u.message) return handleMessage(u.message);
  }
  return { handleUpdate };
}
