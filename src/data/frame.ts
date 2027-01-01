/**
 * 화면 한 장에서 하는 일의 한도.
 * maxTicks: 한 장에 돌리는 틱(0.1초) 수. 8배속은 1초에 80틱이라 20장 아래로 떨어지면 밀린 셈을 버리고 그만큼 느려진다 (실제 배속은 Game.pace)
 * speeds: 배속 단추와 글쇠 1·2·3
 * paceSec: 실제 배속을 이만큼(초)씩 모아 잰다
 * shaderWait: 불러오기 화면 뒤에서 셰이더가 다 만들어지기를 기다리는 한도 (ms)
 */
export const FRAME = { maxTicks: 4, speeds: [1, 4, 8], paceSec: 1, shaderWait: 6000 };
