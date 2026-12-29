import {Directive, ElementRef, HostListener, Input, OnChanges, OnDestroy} from '@angular/core';

@Directive({
  selector: 'video[appLoopVideo]',
  standalone: false
})
export class LoopVideoDirective implements OnChanges, OnDestroy {
  @Input({required: true}) appLoopVideo = '';
  private readonly video: HTMLVideoElement;

  constructor(element: ElementRef<HTMLVideoElement>) {
    this.video = element.nativeElement;
    this.video.defaultMuted = true;
    this.video.muted = true;
    this.video.loop = true;
    this.video.autoplay = true;
    this.video.playsInline = true;
    this.video.disablePictureInPicture = true;
  }

  ngOnChanges(): void {
    if (this.video.src === this.appLoopVideo) return;
    this.video.src = this.appLoopVideo;
    this.video.load();
  }

  ngOnDestroy(): void {
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
  }

  @HostListener('canplay')
  @HostListener('document:visibilitychange')
  public resume(): void {
    if (document.hidden || !this.video.paused || this.video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return;
    void this.video.play().catch(() => undefined);
  }
}
