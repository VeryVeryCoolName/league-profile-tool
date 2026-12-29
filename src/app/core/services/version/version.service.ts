import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import {catchError, firstValueFrom, Observable, of, shareReplay, tap} from 'rxjs';
import {timeout} from 'rxjs/operators';

@Injectable({
  providedIn: 'root'
})
export class VersionService {
  private readonly githubLatestReleaseUrl = 'https://api.github.com/repos/VeryVeryCoolName/league-profile-tool/releases/latest';
  private readonly githubFallbackVersionUrls = [
    'https://raw.githubusercontent.com/VeryVeryCoolName/league-profile-tool/main/version.json',
    'https://raw.githubusercontent.com/VeryVeryCoolName/league-profile-tool/main/package.json',
    'https://raw.githubusercontent.com/VeryVeryCoolName/league-profile-tool/master/version.json',
    'https://raw.githubusercontent.com/VeryVeryCoolName/league-profile-tool/master/package.json'
  ];
  private readonly githubVersionTimeoutMs = 5000;
  private readonly githubVersionRetryDelayMs = 2000;
  private readonly dataDragonVersionCacheKey = 'league-profile-tool.data-dragon-version';
  private readonly dataDragonVersions = this.http
    .get<string[]>('https://ddragon.leagueoflegends.com/api/versions.json')
    .pipe(timeout(8000))
    .pipe(tap(versions => {
      if (versions.length) {
        try { localStorage.setItem(this.dataDragonVersionCacheKey, versions[0]); } catch {}
      }
    }))
    .pipe(shareReplay({bufferSize: 1, refCount: false}));
  private latestVersionPromise: Promise<string> | null = null;

  constructor(private http: HttpClient) {
  }

  apiVersion(): Observable<string[]> {
    return this.dataDragonVersions.pipe(catchError(() => of(this.cachedDataDragonVersion())));
  }

  private cachedDataDragonVersion(): string[] {
    try {
      const cached = localStorage.getItem(this.dataDragonVersionCacheKey) || '';
      return cached ? [cached] : [];
    } catch {
      return [];
    }
  }

  async latestGithubVersion(): Promise<string> {
    if (this.latestVersionPromise !== null) return this.latestVersionPromise;
    this.latestVersionPromise = this.fetchLatestGithubVersion().catch(error => {
      this.latestVersionPromise = null;
      throw error;
    });
    return this.latestVersionPromise;
  }

  private async fetchLatestGithubVersion(): Promise<string> {
    try {
      return await this.fetchLatestGithubVersionOnce();
    } catch (error) {
      await this.delay(this.githubVersionRetryDelayMs);
      return await this.fetchLatestGithubVersionOnce();
    }
  }

  private async fetchLatestGithubVersionOnce(): Promise<string> {
    const fallbackVersion = this.firstSuccessfulVersion(this.githubFallbackVersionUrls);
    fallbackVersion.catch(() => {});

    try {
      return await this.fetchGithubVersionUrl(this.githubLatestReleaseUrl);
    } catch (error) {
      return await fallbackVersion;
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private async firstSuccessfulVersion(urls: string[]): Promise<string> {
    return await new Promise<string>((resolve, reject) => {
      let pending = urls.length;
      let settled = false;

      urls.forEach(url => {
        this.fetchGithubVersionUrl(url).then(version => {
          if (settled) return;
          settled = true;
          resolve(version);
        }).catch(() => {
          pending--;
          if (pending === 0 && !settled) reject(new Error('Could not check GitHub version.'));
        });
      });
    });
  }

  private async fetchGithubVersionUrl(url: string): Promise<string> {
    const response = await firstValueFrom(this.http.get(url).pipe(timeout(this.githubVersionTimeoutMs)));
    const version = this.extractVersion(response);
    if (!version) throw new Error('GitHub version response did not include a version.');
    return version;
  }

  private extractVersion(response: any): string {
    if (!response) return '';
    if (typeof response === 'string') return this.findVersion(response);

    const candidate = response.version || response.tag_name || response.name;
    if (candidate) return this.findVersion(String(candidate));

    return '';
  }

  private findVersion(value: string): string {
    const match = /v?\.?(\d+\.\d+\.\d+)/i.exec(value);
    return match ? match[1] : '';
  }
}
