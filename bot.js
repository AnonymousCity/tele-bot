import axios from 'axios';
import TelegramBot from 'node-telegram-bot-api';
import puppeteer from 'puppeteer';

const API_PR = 'https://api.pr.social/api/v1';
const API_TOKEN_PR = 'prsa_7154fcc16923a19f2c92f1b85ae26261f77ddec11943cc64';        // Ganti token PR.SOCIAL mu
const SERVICE_ID = 1;                                // Ganti sesuai layanan yang kamu gunakan
const PLATFORM = 'instagram';
const INSTAGRAM_ACCOUNTS = ['obito33465'];            // Username IG yang terhubung

const TELEGRAM_TOKEN = '9162279592:AAEcVJgTzIc5Uzh9S7rB3RXB5ZRuyLEiaCU';   // Ganti token bot Telegram mu
const TELEGRAM_USERNAME = 'farmdollar18'; // Username Telegram untuk info bot

let isRunning = false;
let jobInterval = null;
let browser, page;

const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

async function linkAccounts() {
  try {
    const res = await axios.post(`${API_PR}/accounts/add`, {
      platform: PLATFORM,
      usernames: INSTAGRAM_ACCOUNTS,
    }, { params: { api_token: API_TOKEN_PR }});
    return res.data;
  } catch (err) {
    return { error: err.message };
  }
}

async function getOrders() {
  try {
    const res = await axios.post(`${API_PR}/getOrders`, {
      service_id: SERVICE_ID,
      count: 200,
    }, { params: { api_token: API_TOKEN_PR }});
    return res.data;
  } catch (err) {
    return { error: err.message };
  }
}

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

  await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36');
  await page.setViewport({ width: 1280, height: 800 });

  await page.goto('https://www.instagram.com/accounts/login/', { waitUntil: 'networkidle2' });
  await page.waitForSelector('input[name="username"]', { timeout: 60000 });
  
  await page.type('input[name="username"]', INSTAGRAM_ACCOUNTS[0], { delay: 100 });  // username IG
  await page.type('input[name="password"]', 'pipi9090', { delay: 100 }); // password IG asli
  
  await page.click('button[type="Enter"]');
  await page.waitForNavigation({ waitUntil: 'networkidle2' });
  console.log("Logged into Instagram");
}

function parseUsername(url) {
  const m = url.match(/instagram\.com\/([^\/?]+)/i);
  return m ? m[1] : null;
}

async function followUser(username) {
  try {
    await page.goto(`https://www.instagram.com/${username}/`, { waitUntil: 'networkidle2' });
    await page.waitForTimeout(2000);
    const [followBtn] = await page.$x("//button[text()='Follow']");
    if(followBtn) {
      await followBtn.click();
      await page.waitForTimeout(3000);
      console.log(`Followed ${username}`);
      return true;
    } else {
      console.log(`Already following / button not found for ${username}`);
      return false;
    }
  } catch (err) {
    console.log(`Error follow ${username}:`, err.message);
    return false;
  }
}

async function likePost(postUrl) {
  try {
    await page.goto(postUrl, { waitUntil: 'networkidle2' });
    await page.waitForTimeout(2000);

    const alreadyLiked = await page.$('svg[aria-label="Unlike"]');
    if(alreadyLiked){
      console.log('Postingan sudah di-like sebelumnya');
      return false;
    }

    const likeButton = await page.$('svg[aria-label="Like"]');
    if(likeButton) {
      await likeButton.evaluate(el => el.closest('button').click());
      await page.waitForTimeout(3000);
      console.log('Berhasil like postingan:', postUrl);
      return true;
    } else {
      console.log('Button Like tidak ditemukan pada:', postUrl);
      return false;
    }
  } catch(err){
    console.log('Gagal like postingan:', postUrl, err.message);
    return false;
  }
}

async function processOrder(order) {
  const url = order.url;
  if(!url){
    console.log('Order tanpa URL:', order);
    return false;
  }
  
  if(url.includes('/p/')){
    // Tugas post like verifikasi pertama
    return await likePost(url);
  }
  
  if(url.includes('instagram.com/')){
    // Tugas follow akun
    const username = parseUsername(url);
    if(!username){
      console.log('URL profil tidak valid:', url);
      return false;
    }
    return await followUser(username);
  }

  console.log('Tugas tidak dikenali:', order);
  return false;
}

async function jobLoop(chatId) {
  if(!isRunning) return;
  
  const orders = await getOrders();
  
  if(orders.error){
    const retry = orders.retry_after || 60;
    console.log('Error atau no orders:', orders.error);
    await bot.sendMessage(chatId, `Info: ${orders.error}, retry dalam ${retry} detik.`);
    await new Promise(r => setTimeout(r, retry*1000));
    return;
  }
  
  if(!orders.orders || orders.orders.length === 0){
    await bot.sendMessage(chatId, 'Tidak ada pesanan saat ini, menunggu 60 detik...');
    await new Promise(r => setTimeout(r, 60000));
    return;
  }
  
  let reports = [];
  for(const order of orders.orders){
    const success = await processOrder(order);
    if(success){
      reports.push({ order_id: order.order_id, account: order.account });
    }
  }
  
  if(reports.length > 0){
    const reportRes = await reportOrders(reports);
    await bot.sendMessage(chatId, `Laporan: ${reportRes.settled || 0} dari ${reports.length} pesanan selesai.`);
  }
}

bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  if(isRunning){
    bot.sendMessage(chatId, 'Bot sudah berjalan.');
    return;
  }
  bot.sendMessage(chatId, 'Memulai bot PR.SOCIAL dengan automasi Instagram...');
  await igLogin();
  const linkRes = await linkAccounts();
  if(linkRes.error){
    bot.sendMessage(chatId, `Gagal connect akun: ${linkRes.error}`);
    return;
  }
  bot.sendMessage(chatId, `Akun terhubung: ${INSTAGRAM_ACCOUNTS.join(', ')}`);
  isRunning = true;
  bot.sendMessage(chatId, 'Bot berjalan, mengecek pesanan tiap 60 detik...');
  jobInterval = setInterval(() => jobLoop(chatId), 60000);
  await jobLoop(chatId);
});

bot.onText(/\/stop/, (msg) => {
  if(!isRunning){
    bot.sendMessage(msg.chat.id, 'Bot belum berjalan.');
    return;
  }
  clearInterval(jobInterval);
  isRunning = false;
  bot.sendMessage(msg.chat.id, 'Bot dihentikan.');
});

process.on('SIGINT', async () => {
  if(browser){
    await browser.close();
  }
  process.exit();
});
