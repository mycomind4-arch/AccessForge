<template>
  <!-- 11. Standards -->
  <section id="standards" class="scroll-mt-8">
    <h2 class="text-2xl font-bold text-[var(--text-heading)] mb-3">
      11. Standards &amp; compliance alignment
    </h2>
    <p class="text-sm text-[var(--text-secondary)] mb-3 leading-relaxed">
      The tool's design and this policy reference the following standards and regulations.
      Automated alignment does not constitute certification or legal advice; official conformance
      audits remain the deploying organization's responsibility.
    </p>
    <ul class="space-y-2 text-sm text-[var(--text-secondary)] list-disc list-inside ml-2">
      <li>
        <strong>WCAG 2.2 Level AA</strong> (Web Content Accessibility Guidelines, W3C) —
        audits map format-specific checks to relevant success criteria. Some requirements cannot
        be determined automatically and are identified for manual review.
      </li>
      <li>
        <strong>ADA Title II</strong> — informs the tool's diagnostic and remediation framing for
        U.S. state and local government digital content.
      </li>
      <li>
        <strong>Section 508</strong> — may apply to U.S. federal agencies and covered procurements;
        operators must determine which rules govern their deployment.
      </li>
      <li>
        <strong>PDF/UA-1 (ISO 14289-1)</strong> — optional veraPDF checks can surface technical
        conformance signals for PDF output. A machine verdict does not replace expert review.
      </li>
      <li>
        <strong>Organization retention policy</strong> — configure audit-log and report retention
        to match the deploying organization's legal, contractual, and operational requirements.
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
// Static content extracted from pages/data-retention.vue.
</script>
