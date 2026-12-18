import { Box, IconButton, Typography } from '@mui/material';
import { useTranslations } from '@src/stores/TranslationContext';
import { EmojiPicker as Frimousse } from 'frimousse';
import React from 'react';

/**
 * Emojibase data is self-hosted by the client build (see vite.config.ts),
 * as the default CDN is blocked by the content security policy.
 */
const emojibaseUrl = '/emojibase';

interface Props {
  onSelect: (emoji: string) => void;
}

const overlayStyle: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: '14px',
};

/**
 * Searchable emoji picker based on frimousse
 */
export function EmojiPicker({ onSelect }: Props) {
  const { tr, language } = useTranslations();
  return (
    <Frimousse.Root
      locale={language}
      emojibaseUrl={emojibaseUrl}
      onEmojiSelect={({ emoji }) => onSelect(emoji)}
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '352px',
        isolation: 'isolate',
      }}
    >
      <Frimousse.Search
        autoFocus
        aria-label={tr.EmojiPicker.search}
        placeholder={tr.EmojiPicker.search}
        style={{
          position: 'relative',
          zIndex: 10,
          appearance: 'none',
          margin: '8px',
          padding: '8px 10px',
          borderRadius: '6px',
          border: '1px solid #c4c4c4',
          fontSize: '14px',
        }}
      />
      <Frimousse.Viewport
        style={{
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          flex: 1,
        }}
      >
        <Frimousse.Loading style={overlayStyle}>
          {tr.EmojiPicker.loading}
        </Frimousse.Loading>
        <Frimousse.Empty style={overlayStyle}>
          {tr.EmojiPicker.empty}
        </Frimousse.Empty>
        <Frimousse.List
          style={{ userSelect: 'none' }}
          components={{
            CategoryHeader: ({ category, ...props }) => (
              <Typography
                {...props}
                sx={{
                  fontWeight: 'bold',
                  fontSize: '0.8rem',
                  padding: '0.5rem 0.8rem',
                  backgroundColor: 'background.paper',
                }}
              >
                {category.label}
              </Typography>
            ),
            // Frimousse's `color` prop is a CSS colour, which conflicts with MUI's color prop
            Emoji: ({ emoji, color: _color, ...props }) => (
              <IconButton
                {...props}
                size="small"
                aria-label={emoji.label}
                sx={{
                  width: '100%',
                  borderRadius: 1,
                  color: 'text.primary',
                  '&[data-active]': { backgroundColor: 'action.hover' },
                }}
              >
                {emoji.emoji}
              </IconButton>
            ),
            // Frimousse lays rows out with flex and fixed-size emojis - use a grid
            // with equal columns instead, so that the rows fill the picker width
            Row: ({ children, style, ...props }) => (
              <Box
                {...props}
                style={{
                  ...style,
                  display: 'grid',
                  gridTemplateColumns:
                    'repeat(var(--frimousse-list-columns), minmax(0, 1fr))',
                }}
                sx={{ marginInline: '0.5rem' }}
              >
                {children}
              </Box>
            ),
          }}
        />
        <Frimousse.ActiveEmoji>
          {({ emoji }) => (
            <Box
              sx={{
                position: 'sticky',
                bottom: 0,
                backgroundColor: 'background.paper',
                padding: '0.5rem 0.8rem',
                fontSize: '0.8rem',
              }}
            >
              {emoji ? (
                <>
                  {emoji.emoji} {emoji.label}
                </>
              ) : (
                tr.EmojiPicker.selectEmoji
              )}
            </Box>
          )}
        </Frimousse.ActiveEmoji>
      </Frimousse.Viewport>
    </Frimousse.Root>
  );
}
