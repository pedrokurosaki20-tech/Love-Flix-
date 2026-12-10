import React, { useMemo } from 'react';
import { Check, Copy } from 'lucide-react';
import type { ChatMessage, ExternalRoomPeer } from '../types/externalRoom';
import { LOVEFLIX_PRESET_AVATARS } from '../utils/avatars';
import { AnimatedEmoji, isEmojiOnlyMessage, tokenizeChatText } from './AnimatedEmoji';

const SENDER_NAME_TINTS = [
  'text-[#FF858D]',
  'text-[#7DD3FC]',
  'text-[#FDE047]',
  'text-[#86EFAC]',
  'text-[#F9A8D4]',
  'text-[#C4B5FD]',
];

function pickSenderTint(peerId: string): string {
  let hash = 0;
  for (let i = 0; i < peerId.length; i++) {
    hash = (hash * 31 + peerId.charCodeAt(i)) | 0;
  }
  return SENDER_NAME_TINTS[Math.abs(hash) % SENDER_NAME_TINTS.length];
}

export function isSessionWelcomeChatMessage(text: string): boolean {
  return text.startsWith('🎬 Sua sessão está pronta!\n') && text.includes('\nID DA SALA\n#');
}

interface SessaoChatMessageProps {
  message: ChatMessage;
  isMe: boolean;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
  peer?: ExternalRoomPeer;
  copiedLink: boolean;
  onCopyRoomId: () => void;
}

export const SessaoChatMessage: React.FC<SessaoChatMessageProps> = ({
  message,
  isMe,
  isFirstInGroup,
  isLastInGroup,
  peer,
  copiedLink,
  onCopyRoomId,
}) => {
  const timeLabel = useMemo(
    () =>
      new Date(message.createdAtMs).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    [message.createdAtMs]
  );

  const emojiCheck = useMemo(() => isEmojiOnlyMessage(message.text), [message.text]);
  const tokens = useMemo(() => tokenizeChatText(message.text), [message.text]);
  const senderTint = useMemo(() => pickSenderTint(message.peerId), [message.peerId]);

  if (message.peerId === 'system:notice') {
    return (
      <div className="flex justify-center py-1.5">
        <span className="border-y border-white/[0.06] px-3 py-1 text-center text-[11.5px] font-medium text-white/60">
          {message.text}
        </span>
      </div>
    );
  }

  if (isSessionWelcomeChatMessage(message.text)) {
    const [headline, intro, invitation, idLabel, idValue, closing] = message.text.split('\n');
    return (
      <article className="mx-auto my-1.5 w-full max-w-sm space-y-2.5 rounded-2xl border border-[#E50914]/25 bg-gradient-to-br from-[#251012] to-[#151112] p-3.5 shadow-lg shadow-black/25">
        <div className="space-y-1">
          <h2 className="text-sm font-extrabold leading-snug text-white">{headline}</h2>
          <p className="text-xs leading-relaxed text-white/80">{intro}</p>
          <p className="text-xs leading-relaxed text-white/80">{invitation}</p>
        </div>
        <div className="rounded-xl border border-[#E50914]/25 bg-black/35 px-3 py-2">
          <p className="mb-0.5 text-[10px] font-bold uppercase tracking-[0.16em] text-[#FF7A83]">
            {idLabel}
          </p>
          <button
            type="button"
            onClick={onCopyRoomId}
            className="flex w-full items-center justify-between gap-2 text-left font-mono text-base sm:text-lg font-black tracking-wide text-white hover:text-[#FF7A83]"
            title="Copiar ID da sala"
          >
            <span className="select-all">{idValue}</span>
            {copiedLink ? (
              <Check className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <Copy className="h-4 w-4 shrink-0 text-[#E50914]" />
            )}
          </button>
        </div>
        <p className="text-xs font-semibold text-white/85">{closing}</p>
      </article>
    );
  }

  // Big animated emoji-only message (1–3 emojis)
  if (emojiCheck.emojiOnly) {
    return (
      <div
        className={`flex gap-2.5 ${isMe ? 'justify-end' : 'justify-start'} ${
          isFirstInGroup ? 'mt-3' : 'mt-1'
        }`}
      >
        {!isMe && (
          <div className="w-7 shrink-0 pt-0.5">
            {isFirstInGroup && (
              <img
                src={peer?.avatarSrc || LOVEFLIX_PRESET_AVATARS[0].src}
                alt={message.name}
                className="h-7 w-7 rounded-full border border-white/15 object-cover"
                onError={(ev) => {
                  ev.currentTarget.src = LOVEFLIX_PRESET_AVATARS[0].src;
                }}
              />
            )}
          </div>
        )}

        <div className={`flex max-w-[82%] flex-col ${isMe ? 'items-end' : 'items-start'}`}>
          {!isMe && isFirstInGroup && (
            <span className={`mb-1 px-1 text-[12px] font-bold leading-none ${senderTint}`}>
              {message.name}
            </span>
          )}
          <div className="flex flex-wrap items-center gap-1 rounded-2xl bg-white/[0.04] px-3.5 py-2.5 border border-white/[0.07]">
            {emojiCheck.emojis.map((em, idx) => (
              <AnimatedEmoji key={`${message.id}-em-${idx}`} emoji={em} size="jumbo" />
            ))}
          </div>
          {isLastInGroup && (
            <span className="mt-1 px-1 text-[10.5px] font-medium text-white/45 tabular-nums">
              {timeLabel}
            </span>
          )}
        </div>
      </div>
    );
  }

  const incomingRadius =
    isFirstInGroup && isLastInGroup
      ? 'rounded-[18px] rounded-tl-[5px]'
      : isFirstInGroup
      ? 'rounded-[18px] rounded-tl-[5px] rounded-bl-[8px]'
      : isLastInGroup
      ? 'rounded-[18px] rounded-tl-[8px]'
      : 'rounded-[18px] rounded-tl-[8px] rounded-bl-[8px]';

  const outgoingRadius =
    isFirstInGroup && isLastInGroup
      ? 'rounded-[18px] rounded-tr-[5px]'
      : isFirstInGroup
      ? 'rounded-[18px] rounded-tr-[5px] rounded-br-[8px]'
      : isLastInGroup
      ? 'rounded-[18px] rounded-tr-[8px]'
      : 'rounded-[18px] rounded-tr-[8px] rounded-br-[8px]';

  return (
    <div
      className={`flex gap-2.5 ${isMe ? 'justify-end' : 'justify-start'} ${
        isFirstInGroup ? 'mt-3' : 'mt-1'
      }`}
    >
      {!isMe && (
        <div className="w-7 shrink-0 pt-0.5">
          {isFirstInGroup && (
            <img
              src={peer?.avatarSrc || LOVEFLIX_PRESET_AVATARS[0].src}
              alt={message.name}
              className="h-7 w-7 rounded-full border border-white/15 object-cover shadow-sm"
              onError={(ev) => {
                ev.currentTarget.src = LOVEFLIX_PRESET_AVATARS[0].src;
              }}
            />
          )}
        </div>
      )}

      <div className={`flex max-w-[84%] flex-col ${isMe ? 'items-end' : 'items-start'}`}>
        <div
          className={`relative w-full break-words px-3.5 py-2.5 shadow-[0_2px_10px_rgba(0,0,0,0.32)] ${
            isMe
              ? `${outgoingRadius} border border-[#FF4D58]/25 bg-gradient-to-br from-[#D90B16] to-[#AD0812] text-white`
              : `${incomingRadius} border border-white/[0.11] bg-[#1B1C22] text-[#F4F5F7]`
          }`}
        >
          {!isMe && isFirstInGroup && (
            <p className={`mb-1 text-[12px] font-bold leading-tight ${senderTint}`}>
              {message.name}
            </p>
          )}
          <div className="whitespace-pre-line text-[14px] sm:text-[14.5px] leading-[1.48] font-normal tracking-[0.005em]">
            {tokens.map((tok, idx) =>
              tok.type === 'emoji' ? (
                <AnimatedEmoji key={`${message.id}-tok-${idx}`} emoji={tok.value} size="inline" />
              ) : (
                <React.Fragment key={`${message.id}-tok-${idx}`}>{tok.value}</React.Fragment>
              )
            )}
            <span
              className={`float-right ml-2.5 mt-1.5 inline-block select-none text-[10.5px] font-medium leading-none tabular-nums ${
                isMe ? 'text-white/75' : 'text-white/50'
              }`}
            >
              {timeLabel}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
