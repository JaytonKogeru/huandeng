import { Film, Image, RefreshCw, ScanLine, Video } from 'lucide-react';
import { useHuandengLocale } from '@/lib/huandeng-locale';
import { ToolbarButton } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

export function MediaInsertMenu({
  disabled,
  onImage,
  onVideo,
  onConvert,
  onFigure,
}: {
  disabled?: boolean;
  onImage: () => void;
  onVideo: () => void;
  onConvert?: () => void;
  onFigure?: () => void;
}) {
  const { locale } = useHuandengLocale();
  const zh = locale.startsWith('zh');
  const name = zh ? '\u5a92\u4f53' : 'Media';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <ToolbarButton
            size="sm"
            variant="ghost"
            disabled={disabled}
            aria-label={name}
            title={name}
          />
        }
      >
        <Film />
        <span className="hd-toolbar-label hd-toolbar-menu-label">{name}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem data-hd-import-images onClick={onImage}>
          <Image />
          {zh ? '\u56fe\u7247\u6216 GIF' : 'Image or GIF'}
        </DropdownMenuItem>
        <DropdownMenuItem data-hd-import-video onClick={onVideo}>
          <Video />
          {zh ? 'MP4 \u89c6\u9891\uff08\u542b\u5c01\u9762\uff09' : 'MP4 video with poster'}
        </DropdownMenuItem>
        {onFigure && (
          <DropdownMenuItem data-hd-import-local-figure onClick={onFigure}>
            <ScanLine />
            {zh
              ? '\u8f6c\u4e3a\u53ef\u7f16\u8f91\u56fe\u5f62\uff08\u79bb\u7ebf\uff09'
              : 'Convert to editable figure (offline)'}
          </DropdownMenuItem>
        )}
        {onConvert && (
          <DropdownMenuItem data-hd-convert-video-gif onClick={onConvert}>
            <RefreshCw />
            {zh ? '\u5c06 MP4 \u8f6c\u4e3a GIF' : 'Convert MP4 to GIF'}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
