<script setup lang="ts">
import { onErrorCaptured, ref } from 'vue';

const hasFailed = ref(false);

onErrorCaptured(error => {
  console.error('Falha ao mostrar a tela', error);
  hasFailed.value = true;
  return false;
});
</script>

<template>
  <section
    v-if="hasFailed"
    class="screen-error tw:grid tw:content-start tw:justify-items-start tw:gap-3 tw:p-7 tw:dark:text-[#e5e7eb]"
    role="alert"
  >
    <strong>Não foi possível mostrar esta tela.</strong>
    <p class="tw:m-0 tw:text-bh-muted tw:dark:text-[#c7d7d4]">
      As outras seções continuam disponíveis no menu.
    </p>
    <button type="button" @click="hasFailed = false">Tentar de novo</button>
  </section>
  <slot v-else></slot>
</template>
