document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-attendance-action]');
  if (!button || !navigator.geolocation) return;
  const status = document.querySelector('[data-attendance-status]');
  button.disabled = true;
  if (status) status.textContent = '위치를 확인하고 있습니다…';
  navigator.geolocation.getCurrentPosition(async ({ coords }) => {
    try {
      const body = new URLSearchParams({ action: button.dataset.attendanceAction, lat: String(coords.latitude), lng: String(coords.longitude) });
      const response = await fetch('/erp2/my-attendance', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
      if (!response.ok) throw new Error('요청에 실패했습니다.');
      if (new URL(response.url).searchParams.has('error')) throw new Error('출퇴근 기록을 확인하세요. 작업장 반경 밖이거나 이미 처리된 기록일 수 있습니다.');
      window.location.reload();
    } catch (error) {
      if (status) status.textContent = error instanceof Error ? error.message : '저장하지 못했습니다.';
      button.disabled = false;
    }
  }, () => {
    if (status) status.textContent = '위치 권한을 허용하고 다시 시도하세요.';
    button.disabled = false;
  }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
});
