import Link from "next/link";

import BrandLockup from "./_components/brand-lockup";
import styles from "./page.module.css";

/**
 * 面談室的公開首頁維持為 Server Component：內容、導覽與介面預覽都是靜態
 * HTML，真正需要瀏覽器狀態的面試工作階段則由 `/practice` 負責。
 */
export default function Home() {
  return (
    <div className={styles.page}>
      <a className={styles.skipLink} href="#main-content">
        跳到主要內容
      </a>

      <header className={styles.siteHeader}>
        <BrandLockup />

        <nav className={styles.primaryNav} aria-label="主要導覽">
          <ul className={styles.navList}>
            <li>
              <a href="#how-it-works">怎麼練習</a>
            </li>
            <li>
              <a href="#feedback">回饋方式</a>
            </li>
            <li>
              <a href="#privacy">資料使用</a>
            </li>
            <li>
              <Link className={styles.settingsNavLink} href="/settings">
                AI 設定
              </Link>
            </li>
          </ul>
        </nav>

        <Link className={styles.headerCta} href="/practice">
          開始模擬面試
          <span aria-hidden="true">↗</span>
        </Link>
      </header>

      <main id="main-content">
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}>ROLE-SPECIFIC PRACTICE</p>
            <h1 id="hero-title">把下一次回答，練習得更有把握。</h1>
            <p className={styles.heroLede}>
              面談室依照你要應徵的職缺，帶你完成一場低壓、接近真實情境的模擬面試。
              每一輪都留下具體的調整方向，讓準備不只停在「再想想看」。
            </p>

            <div className={styles.heroActions}>
              <Link className={styles.primaryCta} href="/practice">
                以職缺開始練習
                <span aria-hidden="true">↗</span>
              </Link>
              <a className={styles.textCta} href="#how-it-works">
                先看流程
                <span aria-hidden="true">↓</span>
              </a>
              <Link className={styles.textCta} href="/settings">
                設定自己的 AI
                <span aria-hidden="true">↗</span>
              </Link>
            </div>

            <p className={styles.heroNote}>
              <span className={styles.noteMark} aria-hidden="true" />
              繁體中文練習&nbsp;·&nbsp;不需要建立帳號
            </p>
          </div>

          <div className={styles.heroVisual}>
            <p className={styles.visualAnnotation}>
              <span>01</span> 從職缺開始
            </p>
            <Link
              className={styles.interfacePreviewLink}
              href="/practice"
              aria-label="進入練習工作區，開始模擬面試"
            >
            <figure
              className={styles.interfacePreview}
              aria-labelledby="preview-title"
            >
              <figcaption className={styles.previewChrome}>
                <span className={styles.previewWindowDots} aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span>練習工作區</span>
                <span className={styles.previewStatus}>準備中</span>
              </figcaption>

              <div className={styles.previewBody}>
                <div className={styles.previewHeading}>
                  <span className={styles.previewNumber}>01</span>
                  <div>
                    <p>先設定這次練習</p>
                    <h2 id="preview-title">面試設定</h2>
                  </div>
                </div>

                <div className={styles.previewField}>
                  <span className={styles.previewLabel}>職缺描述</span>
                  <p>
                    我們正在尋找能把複雜需求整理成清楚體驗的產品設計師……
                  </p>
                </div>

                <div className={styles.previewOptions}>
                  <div>
                    <span className={styles.previewLabel}>面試題數</span>
                    <strong>03</strong>
                  </div>
                  <div>
                    <span className={styles.previewLabel}>語言</span>
                    <strong>繁體中文</strong>
                  </div>
                </div>

                <div className={styles.previewAction} aria-hidden="true">
                  <span>開始面試</span>
                  <span>↗</span>
                </div>
              </div>
            </figure>
            </Link>
            <p className={styles.visualCaption}>點擊示意畫面，進入練習工作區 ↗</p>
          </div>
        </section>

        <section
          className={`${styles.section} ${styles.workflow}`}
          id="how-it-works"
          aria-labelledby="workflow-title"
        >
          <div className={styles.sectionIntro}>
            <p className={styles.eyebrow}>THE SESSION</p>
            <h2 id="workflow-title">先讀懂職缺，再回答自己的故事。</h2>
            <p>
              從你真正想去的職位出發，三個步驟完成一次有脈絡的演練。你可以專心回答，其他整理工作交給面談室。
            </p>
          </div>

          <ol className={styles.steps}>
            <li className={styles.step}>
              <span className={styles.stepNumber}>01</span>
              <div>
                <h3>貼上職缺</h3>
                <p>放入職缺描述，讓問題對準這次面試真正重視的能力。</p>
              </div>
            </li>
            <li className={styles.step}>
              <span className={styles.stepNumber}>02</span>
              <div>
                <h3>回答問題</h3>
                <p>依序完成幾輪問答；問題會承接前一個回答，保持對話感。</p>
              </div>
            </li>
            <li className={styles.step}>
              <span className={styles.stepNumber}>03</span>
              <div>
                <h3>讀懂回饋</h3>
                <p>看見回答中有效的地方，以及下一次可以補得更清楚的細節。</p>
              </div>
            </li>
          </ol>
        </section>

        <section
          className={`${styles.section} ${styles.feedback}`}
          id="feedback"
          aria-labelledby="feedback-title"
        >
          <div className={styles.feedbackCopy}>
            <p className={styles.eyebrow}>FEEDBACK WITH CONTEXT</p>
            <h2 id="feedback-title">不是一句「表現不錯」，而是下一次能採用的做法。</h2>
            <p>
              每場練習結束後，面談室會把整體觀察拆回每一題：你的回答已經說清楚什麼、哪裡還少了脈絡，以及如何用自己的真實經驗補上來。
            </p>
            <p className={styles.disclaimer}>
              回饋是練習用的整理，不是錄取預測，也不替你虛構經歷。
            </p>
          </div>

          <figure
            className={styles.feedbackSheet}
            aria-labelledby="feedback-sheet-title"
          >
            <figcaption className={styles.sheetHeader}>
              <span id="feedback-sheet-title">面試回饋 / 逐題</span>
              <span>示意畫面</span>
            </figcaption>
            <article className={styles.feedbackItem}>
              <span className={styles.feedbackNumber}>01</span>
              <div>
                <p className={styles.feedbackLabel}>回答架構</p>
                <h3>先說情境，再交代你的取捨。</h3>
                <ul>
                  <li>把你負責的範圍說在前面</li>
                  <li>補上判斷背後的理由</li>
                </ul>
              </div>
            </article>
            <article className={styles.feedbackItem}>
              <span className={styles.feedbackNumber}>02</span>
              <div>
                <p className={styles.feedbackLabel}>下一步</p>
                <h3>讓結果回到職缺正在尋找的能力。</h3>
                <p className={styles.sheetNote}>
                  以你提供的實際經驗為基礎，整理可再說明的證據。
                </p>
              </div>
            </article>
            <p className={styles.sheetFooter}>文字脈絡，和分數一樣重要。</p>
          </figure>
        </section>

        <section
          className={`${styles.section} ${styles.privacy}`}
          id="privacy"
          aria-labelledby="privacy-title"
        >
          <div className={styles.privacyMark} aria-hidden="true">
            <span>DATA NOTE</span>
            <strong>01</strong>
            <span>透明使用</span>
          </div>
          <div className={styles.privacyCopy}>
            <p className={styles.eyebrow}>A CLEAR BOUNDARY</p>
            <h2 id="privacy-title">你的內容，服務這一次練習。</h2>
            <p>
              面談室目前不要求建立帳號，也不提供跨工作階段的練習紀錄。職缺描述與回答只留在這次瀏覽器工作階段；你送出每一輪時，面試內容會經由本站伺服器傳給你選定的 AI 服務，用來產生下一題或整理回饋。
            </p>
            <p>
              你在「AI 設定」頁選擇的 provider、API key、model 與 base URL，會另存於瀏覽器的 localStorage，直到你主動清除。每次面試請求也會把面試資料與 API key 一起經由本站伺服器轉送給所選 provider；面談室程式不會持久化或記錄 API key，但 provider 與 hosting 的資料保留、請求記錄政策仍適用。
            </p>
            <p className={styles.privacyReminder}>
              請不要貼上身分證號、聯絡方式或公司機密等不必要的敏感資料。上游服務的資料保留方式，仍取決於實際部署環境的設定。
            </p>
          </div>
          <dl className={styles.privacyList}>
            <div>
              <dt>練習內容</dt>
              <dd>本次瀏覽器工作階段</dd>
            </div>
            <div>
              <dt>AI 設定</dt>
              <dd>localStorage，直到你清除</dd>
            </div>
            <div>
              <dt>傳送路徑</dt>
              <dd>本站伺服器 → 所選 provider</dd>
            </div>
            <div>
              <dt>請自行避免</dt>
              <dd>敏感個資與機密</dd>
            </div>
          </dl>
        </section>

        <section className={styles.finalCta} aria-labelledby="final-cta-title">
          <div>
            <p className={styles.eyebrow}>READY WHEN YOU ARE</p>
            <h2 id="final-cta-title">把準備，交給下一個具體回答。</h2>
            <p>帶著一個職缺描述進來，離開時帶走更清楚的下一步。</p>
          </div>
          <Link className={styles.finalCtaLink} href="/practice">
            開始一場練習
            <span aria-hidden="true">↗</span>
          </Link>
        </section>
      </main>

      <footer className={styles.footerBand}>
        <div className={styles.footer}>
          <div className={styles.footerIdentity}>
            <BrandLockup />
            <p>為重要的面談，留一點練習的空間。</p>
          </div>

          <nav className={styles.footerNav} aria-label="頁尾導覽">
            <a href="#how-it-works">怎麼練習</a>
            <a href="#feedback">回饋方式</a>
            <a href="#privacy">資料使用</a>
            <Link href="/settings">AI 設定</Link>
            <Link href="/practice">開始練習</Link>
          </nav>

          <div className={styles.footerBottom}>
            <span>面談室 / AI INTERVIEW STUDIO</span>
            <span>練習回饋，不是錄取預測。</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
