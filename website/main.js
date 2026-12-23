/* GH Release Downloader 官网交互
   仅做渐进增强：移动端菜单、滚动阴影、复制校验命令。无脚本时页面仍完整可用。 */
(() => {
  "use strict";

  // 移动端导航：点击外部、按 Esc 或选择链接后关闭
  const mobileNav = document.querySelector(".mobile-nav");
  if (mobileNav) {
    const summary = mobileNav.querySelector("summary");
    const close = () => mobileNav.removeAttribute("open");

    document.addEventListener("click", (event) => {
      if (mobileNav.open && !mobileNav.contains(event.target)) close();
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && mobileNav.open) {
        close();
        if (summary) summary.focus();
      }
    });

    mobileNav.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", close);
    });
  }

  // 吸顶页头在滚动后增加一层浅阴影
  const head = document.querySelector(".site-head");
  if (head) {
    const sync = () => head.classList.toggle("is-scrolled", window.scrollY > 4);
    sync();
    window.addEventListener("scroll", sync, { passive: true });
  }

  // 复制校验命令
  const copyText = async (text) => {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    if (!ok) throw new Error("copy failed");
  };

  document.querySelectorAll("[data-copy-code]").forEach((button) => {
    const label = button.textContent;
    button.addEventListener("click", async () => {
      const code = button.closest(".code-card")?.querySelector("pre code");
      if (!code) return;
      try {
        await copyText(code.textContent.replace(/\s+$/, ""));
        button.textContent = "已复制";
        button.classList.add("is-copied");
      } catch {
        button.textContent = "复制失败";
      }
      window.setTimeout(() => {
        button.textContent = label;
        button.classList.remove("is-copied");
      }, 1800);
    });
  });
})();
