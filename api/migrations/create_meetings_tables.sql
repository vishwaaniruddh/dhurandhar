-- Meetings Module Tables
-- Run this SQL in your MySQL/phpMyAdmin

CREATE TABLE IF NOT EXISTS meetings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  meeting_code VARCHAR(20) NOT NULL UNIQUE,
  title VARCHAR(255) DEFAULT 'Untitled Meeting',
  created_by INT NOT NULL,
  tenant_id INT DEFAULT NULL,
  access_type ENUM('open','organization','invite_only') DEFAULT 'organization',
  status ENUM('waiting','active','ended') DEFAULT 'waiting',
  is_locked TINYINT(1) DEFAULT 0,
  max_participants INT DEFAULT 10,
  scheduled_at DATETIME DEFAULT NULL,
  started_at DATETIME DEFAULT NULL,
  ended_at DATETIME DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS meeting_participants (
  id INT AUTO_INCREMENT PRIMARY KEY,
  meeting_id INT NOT NULL,
  user_id INT NOT NULL,
  status ENUM('in_lobby','admitted','denied','joined','left') DEFAULT 'in_lobby',
  role ENUM('host','participant') DEFAULT 'participant',
  joined_at TIMESTAMP NULL,
  left_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
