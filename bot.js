import axios from 'axios';
import TelegramBot from 'node-telegram-bot-api';
import puppeteer from 'puppeteer';

const API_PR = 'https://api.pr.social/api/v1';
const API_TOKEN_PR = 'prsa_7154fcc16923a19f2c92f1b85ae26261f77ddec11943cc64';  // Ganti dengan token PR.SOCIAL kamu
const SERVICE_ID = 1;
const PLATFORM = 'telegram';

const TELEGRAM_TOKEN = '9162279592:AAEcVJgTzIc5Uzh9S7rB3RXB5ZRuyLEiaCU';
const TELEGRAM_ACCOUNTS = ['farmdollar18'];

// Status kontrol bot & Puppeteer
let isRunning = false;
let jobInterval = null;
let browser, page;

const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

// Fungsi hubungkan akun ke PR.SOCIAL
async function linkAccounts() {
  try {
    const res = await axios.post(`${API_PR}/accounts/add`, {
      platform: PLATFORM,
      usernames: TELEGRAM_ACCOUNTS,
    }, { params: { api_token: API_TOKEN_PR }});
    return res.data;
  } catch (err) {
    return { error: err.message };
  }
}

// Ambil pesanan dari PR.SOCIAL
async function getOrders() {
  try {
    const res = await axios.post(`${API_PR}/getOrders`, {
      service_id: SERVICE_ID,
      count: 50,
    }, { params: { api_token: API_TOKEN_PR }});
    return res.data;
  } catch (err) {
    return { error: err.message };
  }
}

// Lapor hasil kerjakan ke PR.SOCIAL
async function reportOrders(reports) {
  try {
    const res = await axios.post(`${API_PR}/report`, {
      reports,
    }, { params: { api_token: API_TOKEN_PR }});
    return res.data;
  } catch (err) {
    return { error: err.message };
  }
}

// Start Puppeteer dan login Instagram
async function igLogin() {
  browser = await puppeteer.launch({
    headless: 'new',
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--no-first-run',
      '--no-zygote',
      '--single-process',
    ],
  });
  page = await browser.newPage();
  await page.goto('https://www.instagram.com/accounts/login/', { waitUntil: 'networkidle2' });
  await page.waitForSelector('input[name="username"]');
  await page.type('input[name="username"]', 'clov3_22', { delay: 100 }); // bisa ganti ke akun Instagram kamu
  await page.type('input[name="password"]', 'Pipi9090', { delay: 100 }); // Ganti password ig kamu
  await page.click('button[type="submit"]');
  await page.waitForNavigation({ waitUntil: 'networkidle2' });
  console.log("Logged into Instagram");
}

// Parsing username Instagram dari URL order
function parseUsername(url) {
  const m = url.match(/instagram\.com\/([^\/?]+)/i);
  return m ? m[1] : null;
}

// Ikuti akun Instagram target sesuai order
async function followUser(username) {
  try {
    await page.goto(`https://www.instagram.com/${username}/`, { waitUntil: 'networkidle2' });
    await page.waitForTimeout(2000);
    const [followButton] = await page.$x("//button[text()='Follow']");
    if(followButton){
      await followButton.click();
      await page.waitForTimeout(3000);
      console.log(`Followed ${username}`);
      return true;
    } else {
      console.log(`Already following / tombol follow tidak ditemukan untuk ${username}`);
      return false;
    }
  } catch (err) {
    console.log(`Error follow ${username}:`, err.message);
    return false;
  }
}

// Proses setiap order: follow via Instagram Puppeteer
async function processOrder(order) {
  const usernameTarget = parseUsername(order.url);
  if(!usernameTarget){
    console.log('URL Instagram tidak valid:', order.url);
    return false;
  }
  const success = await followUser(usernameTarget);
  return success;
}

// Loop kerja bot: ambil order, proses, lapor hasil
async function jobLoop(chatId) {
  if(!isRunning) return;

  const batch = await getOrders();

  if(batch.error){
    const retry = batch.retry_after || 60;
    console.log("Error/no orders/flood:", batch.error);
    await bot.sendMessage(chatId, `Info: ${batch.error}, retry dalam ${retry} detik.`);
    await new Promise(r => setTimeout(r, retry * 1000));
    return;
  }

  if(!batch.orders || batch.orders.length === 0){
    await bot.sendMessage(chatId, 'Tidak ada pesanan saat ini, menunggu...');
    await new Promise(r => setTimeout(r, 60000));
    return;
  }

  let reports = [];
  for(let order of batch.orders){
    const success = await processOrder(order);
    if(success){
      reports.push({ order_id: order.order_id, account: order.account });
    }
  }

  if(reports.length > 0){
    const repRes = await reportOrders(reports);
    console.log(`Laporan: settled ${repRes.settled||0} dari ${reports.length} pesanan.`);
    await bot.sendMessage(chatId, `Laporan: ${repRes.settled||0}/${reports.length} pesanan selesai.`);
  }
}

// Perintah /start di Telegram
bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;

  if(isRunning){
    bot.sendMessage(chatId, 'Bot sudah berjalan.');
    return;
  }

  bot.sendMessage(chatId, 'Memulai bot worker PR.SOCIAL dengan automasi Instagram...');

  await igLogin();

  let linkRes = await linkAccounts();
  if(linkRes.error){
    bot.sendMessage(chatId, `Gagal connect akun: ${linkRes.error}`);
    return;
  }

  bot.sendMessage(chatId, `Akun terhubung: ${TELEGRAM_ACCOUNTS.join(', ')}`);

  isRunning = true;
  bot.sendMessage(chatId, 'Bot berjalan, cek pesanan tiap 60 detik.');

  jobInterval = setInterval(() => jobLoop(chatId), 60000);
  await jobLoop(chatId);
});

// Perintah /stop di Telegram
bot.onText(/\/stop/, (msg) => {
  if(!isRunning){
    bot.sendMessage(msg.chat.id, 'Bot belum berjalan.');
    return;
  }
  clearInterval(jobInterval);
  isRunning = false;
  bot.sendMessage(msg.chat.id, 'Bot dihentikan.');
});

// Tutup browser saat proses exit
process.on('SIGINT', async () => {
  if(browser){
    await browser.close();
  }
  process.exit();
});
