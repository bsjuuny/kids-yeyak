// 전용 알림 봇의 채팅 id 를 찾아 금고(kids-yeyak/.env 항목 KIDS_YEYAK_CHAT_ID)에 넣는다.
// 순서: 금고에 KIDS_YEYAK_BOT_TOKEN 을 넣고 → 텔레그램에서 새 봇에게 아무 말이나 보낸 뒤 → 이 파일 실행.
// 토큰·채팅 id 는 화면에 찍지 않는다. 확인 메시지 한 통을 새 봇으로 보낸다.
//   node tools/set-chat-id.mjs
import { execFileSync } from 'node:child_process';
import { readSecrets } from 'file:///C:/github/.secrets/load.mjs';
import { telegramBotApi } from 'file:///C:/github/scheduler/lib/telegram-api.mjs';

const PY = 'C:/github/.venv/Scripts/python.exe';
const VAULT = 'C:/github/.secrets/vault.py';
const token = (readSecrets(['kids-yeyak/.env']) ?? {}).KIDS_YEYAK_BOT_TOKEN;
if (!token) { console.error('금고에 KIDS_YEYAK_BOT_TOKEN 이 없어요. 먼저 넣어 주세요.'); process.exit(1); }

const me = await telegramBotApi(token, 'getMe', {});
const up = await telegramBotApi(token, 'getUpdates', { timeout: 0, allowed_updates: ['message'] });
const chats = new Map();
for (const u of up ?? []) {
  const c = u.message?.chat;
  if (c?.type === 'private') chats.set(String(c.id), c);
}
if (chats.size === 0) { console.error(`@${me?.username} 에게 텔레그램으로 아무 말이나 보낸 뒤 다시 실행해 주세요.`); process.exit(1); }
if (chats.size > 1) { console.error(`이 봇과 대화한 사람이 ${chats.size}명이라 누구인지 정할 수 없어요. 본인만 대화한 상태에서 다시 해 주세요.`); process.exit(1); }
const [chatId] = chats.keys();
execFileSync(PY, [VAULT, 'set', '--file', 'kids-yeyak/.env', 'KIDS_YEYAK_CHAT_ID'], { input: chatId + '\n', stdio: ['pipe', 'ignore', 'inherit'], windowsHide: true });
await telegramBotApi(token, 'sendMessage', { chat_id: chatId, text: '✅ 아이랑 서울 공공예약 접수 알림을 이 봇으로 보내요.' });
console.log(`@${me?.username} 채팅을 금고에 저장하고 확인 메시지를 보냈어요.`);
