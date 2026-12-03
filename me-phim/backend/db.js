import mysql from 'mysql2/promise';

export const pool = mysql.createPool({
  host: 'localhost',
  user: 'root',
  password: '12345', // Thay bằng mật khẩu thật trên máy bạn
  database: 'web_xem_phim',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});