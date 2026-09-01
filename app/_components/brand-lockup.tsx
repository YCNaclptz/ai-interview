import Link from "next/link";

import styles from "./brand-lockup.module.css";

/**
 * 面談室的最小品牌鎖定：不含互動狀態，因此可由 Server Component 與練習頁
 * 共用；所有使用位置都回到產品首頁，不另外建立設定介面。
 */
export default function BrandLockup() {
  return (
    <Link className={styles.brand} href="/" aria-label="面談室首頁">
      <span className={styles.mark} aria-hidden="true">
        <span />
      </span>
      <span className={styles.copy}>
        <span className={styles.name}>面談室</span>
        <span className={styles.tagline}>AI INTERVIEW STUDIO</span>
      </span>
    </Link>
  );
}
