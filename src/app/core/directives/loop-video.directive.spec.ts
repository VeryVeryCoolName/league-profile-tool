import {ChangeDetectionStrategy, Component, signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {LoopVideoDirective} from './loop-video.directive';

@Component({
  template: '@if (src()) {<video [appLoopVideo]="src()"></video>}',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
class HostComponent {
  public readonly src = signal('data:video/webm;base64,AAAA');
}

describe('LoopVideoDirective', () => {
  let fixture: ComponentFixture<HostComponent>;
  let video: HTMLVideoElement;

  beforeEach(() => {
    TestBed.configureTestingModule({declarations: [HostComponent, LoopVideoDirective]});
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    video = fixture.nativeElement.querySelector('video');
  });

  it('is always muted and loops', () => {
    expect(video.muted).toBeTrue();
    expect(video.loop).toBeTrue();
    expect(video.autoplay).toBeTrue();
    expect(video.src).toBe('data:video/webm;base64,AAAA');
  });

  it('releases the video when it is removed', () => {
    fixture.componentInstance.src.set('');
    fixture.detectChanges();
    expect(video.hasAttribute('src')).toBeFalse();
  });
});
