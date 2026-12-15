<script>
    let { buildInfo, language, versionLabel, builtLabel } = $props();
    let formatted = $derived(new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'medium' })
        .format(new Date(buildInfo.builtAt)));
</script>

<span>{versionLabel} {buildInfo.version} <span aria-hidden="true">·</span> <time datetime={buildInfo.builtAt}>{builtLabel} {formatted}</time></span>
